/**
 * Find the GitLab CI files a tool call covers: one file, every CI file under a directory, or every CI file under the
 * workspace roots. Matches the extension's globs, skips dependency, build, and VCS directories, never follows directory
 * symlinks, walks in name order, and stops at {@link MAX_CI_FILES} files or {@link MAX_DIRECTORIES} directories.
 */

import { readdir, stat } from 'node:fs/promises';
import * as path from 'node:path';
import { Minimatch, minimatch } from 'minimatch';
import { buildFileGlobs, matchesGitLabCIFile } from '../../utils/gitlabCiFileMatcherCore';
import { CONFIG_DEFAULTS } from '../../core/config/defaults';
import { getRuntime } from '../../core/runtime';
import { ToolError } from '../server';
import type { McpWorkspace } from '../adapters/workspace';
import { cleanPath } from './sanitize';

export const MAX_CI_FILES = 500;
/** Directories visited per call; a huge tree stops here even if it holds few CI files. */
export const MAX_DIRECTORIES = 5000;
const SKIPPED_DIRS = new Set([
  'node_modules', '.git', '.venv', 'venv', 'target', 'dist', 'build', 'out', '.next', 'vendor', '.terraform', 'coverage',
]);
const MAX_DEPTH = 20;

export interface CiFileSet {
  files: string[];
  /** True when the walk stopped at a cap. */
  truncated: boolean;
}

export interface WalkLimits {
  maxFiles?: number;
  maxDirectories?: number;
}

function configuredGlobs(): string[] {
  return buildFileGlobs(getRuntime().config.get<string[]>('additionalFileGlobs', CONFIG_DEFAULTS.additionalFileGlobs));
}

interface WalkState {
  /** Whether a file the walk reaches is collected. */
  matches(file: string): boolean;
  /** Whether the walk goes into a directory, by its name. */
  enters(name: string): boolean;
  found: string[];
  directories: number;
  maxFiles: number;
  maxDirectories: number;
}

/**
 * Walks `dir` depth-first in name order, collecting the files `state.matches` accepts.
 *
 * @param dir - Directory to walk.
 * @param state - What to collect, what's been found, and the caps.
 * @param depth - How deep `dir` is below the start.
 * @returns `true` when a cap stopped the walk.
 */
async function walk(dir: string, state: WalkState, depth: number): Promise<boolean> {
  if (depth > MAX_DEPTH) return false;
  if (state.directories >= state.maxDirectories) return true;
  state.directories++;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!state.enters(entry.name)) continue;
      if (await walk(full, state, depth + 1)) return true;
    } else if (entry.isFile() && state.matches(full)) {
      state.found.push(full);
      if (state.found.length >= state.maxFiles) return true;
    }
  }
  return false;
}

export const PATH_NOT_FOUND = 'not found under the workspace roots';

/**
 * Finds the GitLab CI files under one path, or under every root.
 *
 * @param workspace - The roots.
 * @param userPath - A file or directory, absolute or relative to the first root. Omitted: every root.
 * @param limits - File and directory caps; the defaults apply where unset.
 * @returns The CI files found, and whether a cap stopped the walk.
 * @throws {ToolError} When the path doesn't resolve inside a root.
 */
export async function collectCiFiles(workspace: McpWorkspace, userPath?: string, limits: WalkLimits = {}): Promise<CiFileSet> {
  const state = walkState(isCiFile(), limits);
  const starts = userPath === undefined ? workspace.roots() : [await workspace.resolve(userPath)];
  let truncated = false;
  for (const start of starts) {
    if (start === null) {
      throw new ToolError(
        `${userPath} is ${PATH_NOT_FOUND}. The server only reads files inside the VS Code workspace folders ` +
          `(${workspace.roots().map(cleanPath).join(', ') || 'none'}); add the file's folder to the workspace to check it.`
      );
    }
    if ((await stat(start)).isFile()) {
      state.found.push(start);
    } else if (await walk(start, state, 0)) {
      truncated = true;
      break;
    }
  }
  return { files: await containedFiles(workspace, state), truncated };
}

/**
 * Builds the default file test for a walk.
 *
 * @returns A test for GitLab CI files by the built-in globs plus `additionalFileGlobs`, read from config once.
 */
function isCiFile(): (file: string) => boolean {
  const globs = configuredGlobs();
  return (file) => matchesGitLabCIFile(file, 'yaml', globs);
}

/**
 * Starts a walk.
 *
 * @param matches - Which files the walk collects.
 * @param limits - File and directory caps; the defaults apply where unset.
 * @param named - Directory names the walk enters even though it skips them by default.
 * @returns A fresh walk state.
 */
function walkState(matches: (file: string) => boolean, limits: WalkLimits, named: ReadonlySet<string> = new Set()): WalkState {
  return {
    matches,
    enters: (name) => !SKIPPED_DIRS.has(name) || named.has(name),
    found: [],
    directories: 0,
    maxFiles: limits.maxFiles ?? MAX_CI_FILES,
    maxDirectories: limits.maxDirectories ?? MAX_DIRECTORIES,
  };
}

/**
 * Keeps the files whose real path is inside a root: a symlinked file found by the walk can point anywhere.
 *
 * @param workspace - The roots.
 * @param state - A finished walk.
 * @returns Real paths, deduplicated, up to the walk's file cap.
 */
async function containedFiles(workspace: McpWorkspace, state: WalkState): Promise<string[]> {
  const contained = await Promise.all(state.found.slice(0, state.maxFiles).map((file) => workspace.resolve(file)));
  return [...new Set(contained.filter((file): file is string => file !== null))];
}

export interface PatternFileSet extends CiFileSet {
  /** Patterns, as given, that selected no file. */
  unmatched: string[];
}

/**
 * Converts a path to `/` separators.
 *
 * @param filePath - A path with platform separators.
 * @returns The path with `/` separators, as minimatch expects.
 */
function toPosix(filePath: string): string {
  return filePath.split(path.sep).join('/');
}

/**
 * Tells a glob from a plain path.
 *
 * @param pattern - A path or glob.
 * @returns `true` when it has glob characters, braces included.
 */
function hasMagic(pattern: string): boolean {
  return new Minimatch(pattern, { dot: true, magicalBraces: true }).hasMagic();
}

/**
 * Makes a pattern absolute, for matching against absolute file paths.
 *
 * @param root - Directory relative patterns resolve from.
 * @param pattern - A path or glob, relative or absolute.
 * @returns The pattern as an absolute path with `/` separators and no trailing slash.
 */
function absolutePattern(root: string, pattern: string): string {
  return toPosix(path.isAbsolute(pattern) ? pattern : path.join(root, pattern)).replace(/\/+$/, '');
}

/**
 * Finds the directory to walk for a glob.
 *
 * @param absoluteGlob - An absolute glob with `/` separators.
 * @returns The directory all its matches sit under: its segments before the first one with glob characters.
 */
export function globBase(absoluteGlob: string): string {
  const segments = absoluteGlob.split('/');
  const magic = segments.findIndex((segment) => hasMagic(segment));
  return (magic === -1 ? segments : segments.slice(0, magic)).join('/') || '/';
}

/**
 * Select files by command-line patterns, relative to the first root or absolute: a file is taken as given, a
 * directory is walked for GitLab CI files, and a glob takes every file it matches whatever its name. Both walks skip
 * dependency and build folders such as `node_modules` and `dist`, unless the glob names the folder. A pattern
 * starting with `!` drops the files it matches, or everything under it when it names a directory. With no patterns,
 * every GitLab CI file under the roots. Only files inside a root are returned.
 *
 * @param workspace - The roots; relative patterns resolve from the first.
 * @param patterns - Paths and globs from the command line.
 * @param limits - File and directory caps across all patterns.
 * @returns The files, whether a cap stopped the walk, and the patterns that selected nothing.
 */
export async function collectFiles(workspace: McpWorkspace, patterns: readonly string[], limits: WalkLimits = {}): Promise<PatternFileSet> {
  const root = workspace.roots()[0];
  const includes = patterns.filter((pattern) => !pattern.startsWith('!'));
  const excludes = patterns.filter((pattern) => pattern.startsWith('!')).map((pattern) => absolutePattern(root, pattern.slice(1)));
  const excluded = (file: string) => {
    const target = toPosix(file);
    return excludes.some((pattern) =>
      minimatch(target, pattern, { dot: true }) || (!hasMagic(pattern) && minimatch(target, `${pattern}/**`, { dot: true }))
    );
  };

  if (includes.length === 0) {
    const all = await collectCiFiles(workspace, undefined, limits);
    return { ...all, files: all.files.filter((file) => !excluded(file)), unmatched: [] };
  }

  const ciFile = isCiFile();
  const files: string[] = [];
  const unmatched: string[] = [];
  let truncated = false;
  for (const pattern of includes) {
    const remaining = (limits.maxFiles ?? MAX_CI_FILES) - files.length;
    if (remaining <= 0) {
      truncated = true;
      break;
    }
    const subLimits = { ...limits, maxFiles: remaining };
    let state: WalkState;
    if (hasMagic(pattern)) {
      const glob = absolutePattern(root, pattern);
      // `**/*.yml` shouldn't reach into node_modules, but `dist/**/*.yml` and `**/vendor/*.yml` ask for those folders.
      state = walkState((file) => minimatch(toPosix(file), glob, { dot: true }), subLimits, new Set(glob.split('/')));
      truncated = (await walk(path.resolve(globBase(glob)), state, 0)) || truncated;
    } else {
      // Resolved here so `..` reaches another root; the workspace refuses `..` from agents.
      const start = await workspace.resolve(path.resolve(root, pattern));
      if (start === null) {
        unmatched.push(pattern);
        continue;
      }
      state = walkState(ciFile, subLimits);
      if ((await stat(start)).isFile()) state.found.push(start);
      else truncated = (await walk(start, state, 0)) || truncated;
    }
    const found = await containedFiles(workspace, state);
    if (found.length === 0) unmatched.push(pattern);
    files.push(...found);
  }
  return { files: [...new Set(files)].filter((file) => !excluded(file)), truncated, unmatched };
}
