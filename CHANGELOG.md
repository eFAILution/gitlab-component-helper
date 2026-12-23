# Changelog

All notable changes to this project will be documented in this file.

## [0.25.9](https://github.com/eFAILution/gitlab-component-helper/compare/0.24.0...0.25.9) (2026-12-23)

### Bug Fixes

* **browser:** warn when a source only partly loaded, and retry sooner ([#458](https://github.com/eFAILution/gitlab-component-helper/issues/458)) ([841fb71](https://github.com/eFAILution/gitlab-component-helper/commit/841fb719e864ddeef8fdd979009f679c1d412fd3)), closes [#457](https://github.com/eFAILution/gitlab-component-helper/issues/457)
* **cache:** refetch when componentSources changed since the cache was saved ([#455](https://github.com/eFAILution/gitlab-component-helper/issues/455)) ([a19d48b](https://github.com/eFAILution/gitlab-component-helper/commit/a19d48bc73b576a6cbb89a89324c88337b2fb0cd)), closes [#332](https://github.com/eFAILution/gitlab-component-helper/issues/332)
* **catalog:** report projects that fail during a group listing ([#456](https://github.com/eFAILution/gitlab-component-helper/issues/456)) ([5224340](https://github.com/eFAILution/gitlab-component-helper/commit/5224340602c41615dfce3b3b75622a3a08ebcd97)), closes [#428](https://github.com/eFAILution/gitlab-component-helper/issues/428)
* **config:** replace default component sources that load nothing ([#453](https://github.com/eFAILution/gitlab-component-helper/issues/453)) ([12dce7d](https://github.com/eFAILution/gitlab-component-helper/commit/12dce7d1f16470f902f87c07e33e168c769561e1)), closes [#331](https://github.com/eFAILution/gitlab-component-helper/issues/331)

# [0.24.0](https://github.com/eFAILution/gitlab-component-helper/compare/0.22.0...0.24.0) (2026-12-15)

### Bug Fixes

* **catalog:** list every component in a project with more than 20 templates ([#425](https://github.com/eFAILution/gitlab-component-helper/issues/425)) ([84ad7b5](https://github.com/eFAILution/gitlab-component-helper/commit/84ad7b5cd7c0651f34e0e6f99d37d5e4c3424c19))
* **cli:** say an untrusted host was not contacted instead of a generic fetch failure ([#442](https://github.com/eFAILution/gitlab-component-helper/issues/442)) ([4456d6f](https://github.com/eFAILution/gitlab-component-helper/commit/4456d6fc3953db5c03e6dc87ccb766cfe42ed318)), closes [#441](https://github.com/eFAILution/gitlab-component-helper/issues/441)
* **hover:** drop Open in GitLab when the component link already opens it ([#415](https://github.com/eFAILution/gitlab-component-helper/issues/415)) ([d7f038e](https://github.com/eFAILution/gitlab-component-helper/commit/d7f038e776647cf406bde5a8dea139f7d870d14d)), closes [#414](https://github.com/eFAILution/gitlab-component-helper/issues/414)
* **hover:** style input name, type and default apart, and shorten the link tooltip ([#410](https://github.com/eFAILution/gitlab-component-helper/issues/410)) ([a44d7ca](https://github.com/eFAILution/gitlab-component-helper/commit/a44d7caf2ac08d3345093075644b358042a8cd54)), closes [#408](https://github.com/eFAILution/gitlab-component-helper/issues/408)
* **spec-parser:** read component specs as YAML so array defaults complete as arrays ([#403](https://github.com/eFAILution/gitlab-component-helper/issues/403)) ([4085806](https://github.com/eFAILution/gitlab-component-helper/commit/40858066b8caa6a5d2358a719b31017a60bd3204))
* **validation:** handle component paths written with https:// ([#409](https://github.com/eFAILution/gitlab-component-helper/issues/409)) ([8b7e6ad](https://github.com/eFAILution/gitlab-component-helper/commit/8b7e6ad6ebe195ec29d39afef1971e8ccff36185)), closes [#407](https://github.com/eFAILution/gitlab-component-helper/issues/407)
* **validation:** stop flagging every input as unknown after changing a component's version ([#400](https://github.com/eFAILution/gitlab-component-helper/issues/400)) ([e68c34f](https://github.com/eFAILution/gitlab-component-helper/commit/e68c34f87d6264f8944f0f1d420d7d3aafdf35c6))

### Features

* **cli:** add a CLI that checks GitLab CI files and component templates ([#418](https://github.com/eFAILution/gitlab-component-helper/issues/418)) ([ab9ae50](https://github.com/eFAILution/gitlab-component-helper/commit/ab9ae50eab5e66d527d8bdd3d40972f627279f70))
* **highlighting:** colour CI job scripts as shell ([#395](https://github.com/eFAILution/gitlab-component-helper/issues/395)) ([b7a4e8c](https://github.com/eFAILution/gitlab-component-helper/commit/b7a4e8c3207db022ee66f17131a368804f152e03))
* **linting:** check CI job scripts with ShellCheck ([#396](https://github.com/eFAILution/gitlab-component-helper/issues/396)) ([b1f0be2](https://github.com/eFAILution/gitlab-component-helper/commit/b1f0be26d791528783947671de69127d81df0c91))
* **mcp:** help agents pick catalog components for a repo's CI ([#427](https://github.com/eFAILution/gitlab-component-helper/issues/427)) ([2d18fad](https://github.com/eFAILution/gitlab-component-helper/commit/2d18fad6b81300ae08d8be975a7c3cde6b764e63)), closes [#426](https://github.com/eFAILution/gitlab-component-helper/issues/426)
* **mcp:** publish the MCP server as the gitlab-component-helper npm package ([#435](https://github.com/eFAILution/gitlab-component-helper/issues/435)) ([8ae8903](https://github.com/eFAILution/gitlab-component-helper/commit/8ae8903915ed66a1062336c5d170d2ed8c0a59ad)), closes [#434](https://github.com/eFAILution/gitlab-component-helper/issues/434)
* modernize the UI and cut startup cost ([#405](https://github.com/eFAILution/gitlab-component-helper/issues/405)) ([e65f956](https://github.com/eFAILution/gitlab-component-helper/commit/e65f9569a359d4a2774df04a5c855d8e17043ce9)), closes [#404](https://github.com/eFAILution/gitlab-component-helper/issues/404)

# [0.22.0](https://github.com/eFAILution/gitlab-component-helper/compare/0.20.1...0.22.0) (2026-11-10)

### Bug Fixes

* **ci:** skip the decision record branch rule on the release PR ([#369](https://github.com/eFAILution/gitlab-component-helper/issues/369)) ([325a947](https://github.com/eFAILution/gitlab-component-helper/commit/325a94756002679741ed17e8beea750fd13117ad)), closes [#368](https://github.com/eFAILution/gitlab-component-helper/issues/368)
* **completion:** replace only the version slot after @ so VS Code filters on it ([#379](https://github.com/eFAILution/gitlab-component-helper/issues/379)) ([826cdae](https://github.com/eFAILution/gitlab-component-helper/commit/826cdae948d979e398f3fa98d1728ffdbcb0203d))
* **completion:** use the referenced version's inputs ([#355](https://github.com/eFAILution/gitlab-component-helper/issues/355)) ([d2b984d](https://github.com/eFAILution/gitlab-component-helper/commit/d2b984da7f059c538a5c695126ff4b627c5af408))
* **component:** resolve component versions that contain a slash ([#375](https://github.com/eFAILution/gitlab-component-helper/issues/375)) ([d3a5890](https://github.com/eFAILution/gitlab-component-helper/commit/d3a589078785609406077eede55d34ef926c69f8))
* **core:** harden local includes, git spawning, and YAML handling ([a163429](https://github.com/eFAILution/gitlab-component-helper/commit/a16342999888e0495c83ece4b63b2b20efa14c92))
* **hover:** only trust the detach command in hover markdown ([#362](https://github.com/eFAILution/gitlab-component-helper/issues/362)) ([8f556ac](https://github.com/eFAILution/gitlab-component-helper/commit/8f556ac1dfd0cc5d5d0a738ca8a97562169f11fd))
* **http:** cap responses, add a request deadline, and bound tool calls ([5eaa33a](https://github.com/eFAILution/gitlab-component-helper/commit/5eaa33ae7a999a4d50d055031f9d9564f1698aed))
* **http:** clear the deadline when a request fails to start ([dafc79b](https://github.com/eFAILution/gitlab-component-helper/commit/dafc79b32e510d485d6a46a5b137e17cb5b1da23))
* **mcp:** allow self-managed GitLab on private networks ([f626327](https://github.com/eFAILution/gitlab-component-helper/commit/f6263274684198baf28323d3e35e6962b2f48bbe))
* **mcp:** clean tokens, keep network settings user-scoped, and vet symlinks ([5d1a35e](https://github.com/eFAILution/gitlab-component-helper/commit/5d1a35e170a97258318f7b0312aec111e6aaa740))
* **mcp:** hand tokens over exactly and keep host trust with the launcher ([1cafe4b](https://github.com/eFAILution/gitlab-component-helper/commit/1cafe4b979c49898751318d1c059c1014507171f))
* **mcp:** harden paths, reads, output text, addresses, and the runtime lock ([0f7fac7](https://github.com/eFAILution/gitlab-component-helper/commit/0f7fac7927df4ad0f961f6b37da62d2f886232b2))
* **mcp:** let GCH_TOKEN_GITLAB_COM bind to gitlab.com by default ([473e004](https://github.com/eFAILution/gitlab-component-helper/commit/473e004c3f71960b513a98b23a284489d51ffde7))
* **mcp:** only read hand-off files from the private hand-off folder ([90f766f](https://github.com/eFAILution/gitlab-component-helper/commit/90f766f9dd53a1ecc13039d19d57aeaa489705a6))
* **mcp:** report failed lookups, bound walks, and harden the protocol loop ([9dc2fb1](https://github.com/eFAILution/gitlab-component-helper/commit/9dc2fb1186e1aa9839fe26f1269ad15c511d5988))

### Features

* **mcp:** add a stdio MCP server with get_component_spec ([6e2d336](https://github.com/eFAILution/gitlab-component-helper/commit/6e2d336ef5e5e92fd19802305f8b2ec6d1d8e93b))
* **mcp:** add Node adapters for config, tokens, storage, files, and network ([a26dede](https://github.com/eFAILution/gitlab-component-helper/commit/a26dede752fcd29d29e837679e1f686fee8cdf4a))
* **mcp:** add validation, version, and usage tools ([3a96317](https://github.com/eFAILution/gitlab-component-helper/commit/3a96317d23c999b503cb2adbaf33f85ea1285795))
* **mcp:** cache component specs and start from the extension's cache ([#373](https://github.com/eFAILution/gitlab-component-helper/issues/373)) ([2d965bf](https://github.com/eFAILution/gitlab-component-helper/commit/2d965bf710da839f5a1dbdbfba2ddc45e5474f8c)), closes [#372](https://github.com/eFAILution/gitlab-component-helper/issues/372)
* **mcp:** hand tokens to the server through a one-time file ([03386f4](https://github.com/eFAILution/gitlab-component-helper/commit/03386f4dcdfed89ce6e827de6748c98823b28665))
* **mcp:** register the bundled MCP server with VS Code ([8605244](https://github.com/eFAILution/gitlab-component-helper/commit/86052446ea4d5cf9653e0ae33cbfb4e848455c98))
* **mcp:** report why a component fetch failed ([#371](https://github.com/eFAILution/gitlab-component-helper/issues/371)) ([0cedce2](https://github.com/eFAILution/gitlab-component-helper/commit/0cedce2575abad9bce4fc573c06e83384a469cae)), closes [#370](https://github.com/eFAILution/gitlab-component-helper/issues/370)
* **mcp:** turn the MCP server off by default ([e8941e9](https://github.com/eFAILution/gitlab-component-helper/commit/e8941e93ae32c8b2bd7b5ddf240f8a3c7eab98e9))

## [0.20.1](https://github.com/eFAILution/gitlab-component-helper/compare/0.20.0...0.20.1) (2026-11-08)

# [0.20.0](https://github.com/eFAILution/gitlab-component-helper/compare/0.18.1...0.20.0) (2026-10-21)

### Features

* **component-browser:** insert components into the include list ([#346](https://github.com/eFAILution/gitlab-component-helper/issues/346)) ([e8c8d7c](https://github.com/eFAILution/gitlab-component-helper/commit/e8c8d7c1b07104fb470f53e2b4971969d060da7d))

## [0.18.1](https://github.com/eFAILution/gitlab-component-helper/compare/0.18.0...0.18.1) (2026-10-04)

## [0.17.22](https://github.com/eFAILution/gitlab-component-helper/compare/0.16.12...0.17.22) (2026-10-04)

### Bug Fixes

* **ai:** repair dangling component references in architecture.yaml ([#298](https://github.com/eFAILution/gitlab-component-helper/issues/298)) ([8a93745](https://github.com/eFAILution/gitlab-component-helper/commit/8a9374500072e47cea57eb9aece48711a36bbe6d)), closes [#275](https://github.com/eFAILution/gitlab-component-helper/issues/275) [#271](https://github.com/eFAILution/gitlab-component-helper/issues/271) [#158](https://github.com/eFAILution/gitlab-component-helper/issues/158) [#290](https://github.com/eFAILution/gitlab-component-helper/issues/290)
* **browser:** make version preferences save ([#313](https://github.com/eFAILution/gitlab-component-helper/issues/313)) ([7d253a4](https://github.com/eFAILution/gitlab-component-helper/commit/7d253a44a687eff584a85ab72162e9bedcd2c904))
* **completion:** a !reference tag anywhere in the file breaks all input completion ([#263](https://github.com/eFAILution/gitlab-component-helper/issues/263)) ([d3e81de](https://github.com/eFAILution/gitlab-component-helper/commit/d3e81debb42ecf64f9f6797569a026b1524260ea))
* **completion:** treat boolean inputs as booleans, not quoted strings ([#283](https://github.com/eFAILution/gitlab-component-helper/issues/283)) ([a2f4b09](https://github.com/eFAILution/gitlab-component-helper/commit/a2f4b09bb006a57aae4d976fca7fd9a43994c91d))
* **component:** drop the https:// scheme from inserted components ([#323](https://github.com/eFAILution/gitlab-component-helper/issues/323)) ([81cab30](https://github.com/eFAILution/gitlab-component-helper/commit/81cab30f2f5462aed6565907daf7097454662898))
* **details:** make Refresh Versions work in the browser-opened details panel ([#280](https://github.com/eFAILution/gitlab-component-helper/issues/280)) ([e3cac4f](https://github.com/eFAILution/gitlab-component-helper/commit/e3cac4f9628788e3cb3364a1455d1d263dbfcbdc)), closes [#281](https://github.com/eFAILution/gitlab-component-helper/issues/281)
* **details:** share one message handler across both details-panel entry points ([#300](https://github.com/eFAILution/gitlab-component-helper/issues/300)) ([8f1a991](https://github.com/eFAILution/gitlab-component-helper/commit/8f1a9911574939a49dd6e9ec6048cf28fa11e280))
* **parser:** merge YAML merge keys (`<<:`) as GitLab does ([#274](https://github.com/eFAILution/gitlab-component-helper/issues/274)) ([8bd3ed0](https://github.com/eFAILution/gitlab-component-helper/commit/8bd3ed0e6ca8f8d91ed9c04ed9608c0f8cb129a9))
* **parser:** tolerate any local YAML tag, not just sequence !reference ([#273](https://github.com/eFAILution/gitlab-component-helper/issues/273)) ([42d310c](https://github.com/eFAILution/gitlab-component-helper/commit/42d310c33770e3d4dff30001367da62fc9e53d1c))
* **providers:** match cached component templatePath regardless of ref ([#276](https://github.com/eFAILution/gitlab-component-helper/issues/276)) ([#278](https://github.com/eFAILution/gitlab-component-helper/issues/278)) ([dfed502](https://github.com/eFAILution/gitlab-component-helper/commit/dfed5024f9655d5cd272b122face22414811034a))
* **webview:** restore version switching in the component browser and details panel ([#290](https://github.com/eFAILution/gitlab-component-helper/issues/290)) ([324dc3d](https://github.com/eFAILution/gitlab-component-helper/commit/324dc3d3d2d7a12fa2dc6d0e0291166c6b9744b3))

## [0.16.12](https://github.com/eFAILution/gitlab-component-helper/compare/0.16.11...0.16.12) (2026-09-01)

## [0.16.11](https://github.com/eFAILution/gitlab-component-helper/compare/0.16.10...0.16.11) (2026-08-10)

## [0.16.10](https://github.com/eFAILution/gitlab-component-helper/compare/0.16.9...0.16.10) (2026-08-10)

## [0.16.9](https://github.com/eFAILution/gitlab-component-helper/compare/0.16.8...0.16.9) (2026-08-03)

## [0.16.8](https://github.com/eFAILution/gitlab-component-helper/compare/0.16.7...0.16.8) (2026-07-27)

## [0.16.7](https://github.com/eFAILution/gitlab-component-helper/compare/0.16.6...0.16.7) (2026-07-27)

## [0.16.6](https://github.com/eFAILution/gitlab-component-helper/compare/0.16.5...0.16.6) (2026-07-27)

## [0.16.5](https://github.com/eFAILution/gitlab-component-helper/compare/0.16.4...0.16.5) (2026-07-27)

## [0.16.4](https://github.com/eFAILution/gitlab-component-helper/compare/0.16.2...0.16.4) (2026-07-21)

## [0.16.3](https://github.com/eFAILution/gitlab-component-helper/compare/0.16.2...0.16.3) (2026-07-20)

## [0.16.2](https://github.com/eFAILution/gitlab-component-helper/compare/0.16.1...0.16.2) (2026-07-14)


### Bug Fixes

* **browser:** merge hover-fetched components into their configured source group ([#230](https://github.com/eFAILution/gitlab-component-helper/issues/230)) ([967a8e9](https://github.com/eFAILution/gitlab-component-helper/commit/967a8e9fb2eb2d475a1809b31652df4228bb071f))
* **links:** show component links on first view ([#232](https://github.com/eFAILution/gitlab-component-helper/issues/232)) ([25189a3](https://github.com/eFAILution/gitlab-component-helper/commit/25189a3f30f2c7a94a24bda0f9c68f59cb06b47f))
* **parser:** resolve include in multi-document component templates ([#226](https://github.com/eFAILution/gitlab-component-helper/issues/226)) ([b994abc](https://github.com/eFAILution/gitlab-component-helper/commit/b994abc65bc8e4b3f28ec5b01900aa81aff5948c))
* **validation:** a local include with no spec block is no longer reported as not found ([#228](https://github.com/eFAILution/gitlab-component-helper/issues/228)) ([1d9997b](https://github.com/eFAILution/gitlab-component-helper/commit/1d9997b21bff9eb18f46002a5fc5b297280b34db))

# [0.17.0](https://github.com/eFAILution/gitlab-component-helper/compare/0.16.0...0.17.0) (2026-07-14)


### Bug Fixes

* **security:** escape component data injected into browser webview <script> ([f36dcd5](https://github.com/eFAILution/gitlab-component-helper/commit/f36dcd58ea76299d87d4956a706046a65a5270d2)), closes [#237](https://github.com/eFAILution/gitlab-component-helper/issues/237)


### Features

* derive component descriptions from README when none is declared ([479244d](https://github.com/eFAILution/gitlab-component-helper/commit/479244d9f4e73adb1422595b4aeb14a678d36fbd))

# [0.16.0](https://github.com/eFAILution/gitlab-component-helper/compare/0.14.5...0.16.0) (2026-07-08)


### Bug Fixes

* enum input values aren't offered, and an enum input with a default never shows its dropdown ([#205](https://github.com/eFAILution/gitlab-component-helper/issues/205)) ([7f086e1](https://github.com/eFAILution/gitlab-component-helper/commit/7f086e13f98163dc112bb12959e64cabe7b8520b))
* **matcher:** recognize *.gitlab-ci.{yml,yaml} suffix-named files ([#223](https://github.com/eFAILution/gitlab-component-helper/issues/223)) ([6f3e16e](https://github.com/eFAILution/gitlab-component-helper/commit/6f3e16e809f7dcfacb724a28441cda7745848818))
* no input suggestions for the second of two identical component includes ([#207](https://github.com/eFAILution/gitlab-component-helper/issues/207)) ([9496deb](https://github.com/eFAILution/gitlab-component-helper/commit/9496deb9eb4df6d9be756a972486d19613e32c24))
* **spec-parser:** recognise hyphenated input names ([#212](https://github.com/eFAILution/gitlab-component-helper/issues/212)) ([1180dd9](https://github.com/eFAILution/gitlab-component-helper/commit/1180dd94fb284e2ef41d3516eb30e512ab8abfad)), closes [#211](https://github.com/eFAILution/gitlab-component-helper/issues/211)


### Features

* **httpClient:** follow redirects safely — same-origin only, strip credentials cross-origin ([#222](https://github.com/eFAILution/gitlab-component-helper/issues/222)) ([f8d8b02](https://github.com/eFAILution/gitlab-component-helper/commit/f8d8b02f644a162c1a939937c5c0919caa411780))
* remove custom gitlab-ci language contribution ([#210](https://github.com/eFAILution/gitlab-component-helper/issues/210)) ([a20a4e6](https://github.com/eFAILution/gitlab-component-helper/commit/a20a4e661817847e33ed77405a04bf1ed14145d6))

## [0.14.5](https://github.com/eFAILution/gitlab-component-helper/compare/0.14.4...0.14.5) (2026-07-06)

## [0.14.4](https://github.com/eFAILution/gitlab-component-helper/compare/0.14.3...0.14.4) (2026-07-06)

## [0.14.3](https://github.com/eFAILution/gitlab-component-helper/compare/0.14.2...0.14.3) (2026-07-06)

## [0.14.2](https://github.com/eFAILution/gitlab-component-helper/compare/0.14.1...0.14.2) (2026-07-06)

## [0.14.1](https://github.com/eFAILution/gitlab-component-helper/compare/0.14.0...0.14.1) (2026-06-28)

# [0.14.0](https://github.com/eFAILution/gitlab-component-helper/compare/0.12.2...0.14.0) (2026-06-28)


### Bug Fixes

* **deps:** pin @types/vscode to ^1.120.0 to match engines.vscode ([a6c7626](https://github.com/eFAILution/gitlab-component-helper/commit/a6c7626801519f0388ee188c69008a4975ec8038)), closes [#188](https://github.com/eFAILution/gitlab-component-helper/issues/188) [188/#190](https://github.com/eFAILution/gitlab-component-helper/issues/190)
* diff diagnostics ([#180](https://github.com/eFAILution/gitlab-component-helper/issues/180)) ([fc0ec6a](https://github.com/eFAILution/gitlab-component-helper/commit/fc0ec6a8bf0683430fbd9194c6ac23b41a86a41b))
* Duplicate include line scoping ([#176](https://github.com/eFAILution/gitlab-component-helper/issues/176)) ([625f2ff](https://github.com/eFAILution/gitlab-component-helper/commit/625f2fff5b895550f803c391aa7d3da467a9b928))
* Improve expired token user experience ([#198](https://github.com/eFAILution/gitlab-component-helper/issues/198)) ([2cad09f](https://github.com/eFAILution/gitlab-component-helper/commit/2cad09fb6900244327193b18ca33b076558512af))
* input completions offered outside the input-name slot ([#185](https://github.com/eFAILution/gitlab-component-helper/issues/185)) ([f922edb](https://github.com/eFAILution/gitlab-component-helper/commit/f922edb01d6b34d6e4a927a469ccb0f1d34018b6))
* re-requesting input suggestions after typing part of a new input name returns nothing ([#192](https://github.com/eFAILution/gitlab-component-helper/issues/192)) ([a7c4026](https://github.com/eFAILution/gitlab-component-helper/commit/a7c4026b463a6e549439a8769bedc7fe9d5c196c))
* recognise braced ${VAR} GitLab variables in component URLs ([#182](https://github.com/eFAILution/gitlab-component-helper/issues/182)) ([d522fe4](https://github.com/eFAILution/gitlab-component-helper/commit/d522fe4ca9df90274b3e5f8eee21781b5c883fd3))
* revalidate on edit ([#178](https://github.com/eFAILution/gitlab-component-helper/issues/178)) ([622ff97](https://github.com/eFAILution/gitlab-component-helper/commit/622ff97da16c2e9c82ee5339b16583c4b6cf30ba))
* **version-check:** expand GitLab variables before fetching versions ([#195](https://github.com/eFAILution/gitlab-component-helper/issues/195)) ([54aa5fd](https://github.com/eFAILution/gitlab-component-helper/commit/54aa5fd9beb18894fe8b8de05f7d61d59d3905e8)), closes [#193](https://github.com/eFAILution/gitlab-component-helper/issues/193)


### Features

* **version-check:** detect outdated component versions ([#194](https://github.com/eFAILution/gitlab-component-helper/issues/194)) ([60af4ec](https://github.com/eFAILution/gitlab-component-helper/commit/60af4ec9bfc429b83893950a4d376718960a169d)), closes [#193](https://github.com/eFAILution/gitlab-component-helper/issues/193)

## [0.12.2](https://github.com/eFAILution/gitlab-component-helper/compare/0.12.1...0.12.2) (2026-06-12)

## [0.12.1](https://github.com/eFAILution/gitlab-component-helper/compare/0.12.0...0.12.1) (2026-06-12)

# [0.12.0](https://github.com/eFAILution/gitlab-component-helper/compare/0.10.4...0.12.0) (2026-06-12)


### Bug Fixes

* **api:** paginate tag and version fetches ([#151](https://github.com/eFAILution/gitlab-component-helper/issues/151)) ([ec1ed84](https://github.com/eFAILution/gitlab-component-helper/commit/ec1ed84b32aa6306b4e9299fcf08fc443af6e20b))
* **cache:** cache branch-referenced components with HEAD-SHA revalidation ([#153](https://github.com/eFAILution/gitlab-component-helper/issues/153)) ([6165620](https://github.com/eFAILution/gitlab-component-helper/commit/6165620937779babf69b983e0d3408ebc1dff501))
* completion options enum dropdown ([#169](https://github.com/eFAILution/gitlab-component-helper/issues/169)) ([f09345e](https://github.com/eFAILution/gitlab-component-helper/commit/f09345eb03bf458b7cfa9a3c9e011a27c50b0f0f))
* **completion,validation:** resolve GitLab repo from the active file, not workspace[0] ([#123](https://github.com/eFAILution/gitlab-component-helper/issues/123)) ([db3c570](https://github.com/eFAILution/gitlab-component-helper/commit/db3c5706b10f0de9c8776f7b7af901fe2bccf944))
* component: URLs and Component Browser "Template File" links ([#131](https://github.com/eFAILution/gitlab-component-helper/issues/131)) ([e7da2cd](https://github.com/eFAILution/gitlab-component-helper/commit/e7da2cdfb8efa1b1ae969a637e6cdc379723fed0))
* input completions break after a multi-line array input ([#164](https://github.com/eFAILution/gitlab-component-helper/issues/164)) ([13f5c22](https://github.com/eFAILution/gitlab-component-helper/commit/13f5c2292df48ba174c02ede729ac4fb07c58022))
* Remove legacy single source settings ([#155](https://github.com/eFAILution/gitlab-component-helper/issues/155)) ([f866e29](https://github.com/eFAILution/gitlab-component-helper/commit/f866e2902ec5ff3c8a46353ca791017896158321))


### Features

* monorepo tag scoping ([#171](https://github.com/eFAILution/gitlab-component-helper/issues/171)) ([35cbf52](https://github.com/eFAILution/gitlab-component-helper/commit/35cbf5268e67acea391f4ed39be9bed3c245275c))
* recognise non-canonical GitLab CI file names via additionalFileGlobs ([#125](https://github.com/eFAILution/gitlab-component-helper/issues/125)) ([32aa5a8](https://github.com/eFAILution/gitlab-component-helper/commit/32aa5a85be3c88cd8c8a617b5f1d2c5fc1fd7911))
* support local includes as first-class components ([#129](https://github.com/eFAILution/gitlab-component-helper/issues/129)) ([7ad82cd](https://github.com/eFAILution/gitlab-component-helper/commit/7ad82cd4b78618e4c2fdfab7e7aae927869348f8))

## [0.10.4](https://github.com/eFAILution/gitlab-component-helper/compare/0.10.3...0.10.4) (2026-05-28)


### Bug Fixes

* **ci:** skip release-it dry-run for fork PRs ([#119](https://github.com/eFAILution/gitlab-component-helper/issues/119)) ([ef7a600](https://github.com/eFAILution/gitlab-component-helper/commit/ef7a6001837525f8970785924586d4f15befe25d))
* **completion:** expand GitLab variables in component URLs before parsing ([#114](https://github.com/eFAILution/gitlab-component-helper/issues/114)) ([0999a54](https://github.com/eFAILution/gitlab-component-helper/commit/0999a5452f5c4d4803a8ea1442176d31330b6a90))
* **deps:** bump engines.vscode to match @types/vscode 1.120 ([#120](https://github.com/eFAILution/gitlab-component-helper/issues/120)) ([e36d203](https://github.com/eFAILution/gitlab-component-helper/commit/e36d203295ea3ae7fdbfb82102aeaeea53bfc6ed)), closes [#118](https://github.com/eFAILution/gitlab-component-helper/issues/118)
* **syntax:** correct grammar filename to restore syntax highlighting ([#116](https://github.com/eFAILution/gitlab-component-helper/issues/116)) ([8dab15a](https://github.com/eFAILution/gitlab-component-helper/commit/8dab15a25a495b965e45db6c3e9dece46c422931))

## [0.10.3](https://github.com/eFAILution/gitlab-component-helper/compare/0.10.2...0.10.3) (2026-05-14)

## [0.10.2](https://github.com/eFAILution/gitlab-component-helper/compare/0.10.1...0.10.2) (2026-05-07)


### Bug Fixes

* **ai:** satisfy AICaC v2 schema and remove stale references ([0910a4a](https://github.com/eFAILution/gitlab-component-helper/commit/0910a4a8246f4fb5dd43efe538dfe5d7cdf97a89))

## [0.10.1](https://github.com/eFAILution/gitlab-component-helper/compare/0.10.0...0.10.1) (2026-05-07)

# [0.10.0](https://github.com/eFAILution/gitlab-component-helper/compare/0.8.8...0.10.0) (2026-05-07)


### Bug Fixes

* **componentBrowserProvider:** escape HTML characters in version dropdown and error messages ([dac2e5c](https://github.com/eFAILution/gitlab-component-helper/commit/dac2e5cad4651e2921f92055cee31e65dc0be082))
* **component:** resolve inputs for project-style complex components ([8bae7d1](https://github.com/eFAILution/gitlab-component-helper/commit/8bae7d13a550c8341da0b131479d8d454be7d0a7))
* **deps:** pin @types/vscode to match engines.vscode ([17e756a](https://github.com/eFAILution/gitlab-component-helper/commit/17e756a0333d1ff94de9f742fc1ed0e1eb1ff67b))
* **package:** replace em-dash in markdownDescription with hyphen ([b36cf82](https://github.com/eFAILution/gitlab-component-helper/commit/b36cf824ba6118e07cc3728c10cc1def6c11fb4f))
* **security:** deprecate plain-text gitlabToken setting and prefer SecretStorage ([093f725](https://github.com/eFAILution/gitlab-component-helper/commit/093f725bff8bc37ac677182ffaa65bc5f60ff6e5))


### Features

* **componentService:** enhance component processing to include YAML fragments with reusable anchors ([739f9bb](https://github.com/eFAILution/gitlab-component-helper/commit/739f9bb0ddb12ae8f354f3ca489417b86913e107))
* **discovery:** add configurable template discovery schema and helpers ([8fd7856](https://github.com/eFAILution/gitlab-component-helper/commit/8fd7856eb9a28cc80a182382451495477dd9e1a3))

## [0.8.8](https://github.com/eFAILution/gitlab-component-helper/compare/0.8.7...0.8.8) (2026-04-29)

## [0.8.7](https://github.com/eFAILution/gitlab-component-helper/compare/0.8.6...0.8.7) (2026-04-29)

## [0.8.6](https://github.com/eFAILution/gitlab-component-helper/compare/0.8.5...0.8.6) (2026-04-03)


### Bug Fixes

* **ci:** add issues:write permission to AICaC workflow ([4457c0e](https://github.com/eFAILution/gitlab-component-helper/commit/4457c0e1a9c38e1acb9b9b4f3a52872c5bc2e379))

## [0.8.5](https://github.com/eFAILution/gitlab-component-helper/compare/0.8.4...0.8.5) (2026-04-03)

## [0.8.4](https://github.com/eFAILution/gitlab-component-helper/compare/0.8.3...0.8.4) (2026-03-21)

## [0.8.3](https://github.com/eFAILution/gitlab-component-helper/compare/0.8.2...0.8.3) (2026-03-18)

## [0.8.2](https://github.com/eFAILution/gitlab-component-helper/compare/0.8.1...0.8.2) (2026-03-18)

## [0.8.1](https://github.com/eFAILution/gitlab-component-helper/compare/0.8.0...0.8.1) (2026-03-18)

# [0.8.0](https://github.com/eFAILution/gitlab-component-helper/compare/0.7.0...0.8.0) (2026-03-14)


### Bug Fixes

* **ci:** revert release trigger to push with explicit CI status check ([1302f0e](https://github.com/eFAILution/gitlab-component-helper/commit/1302f0e73448b6e355097c962cf61f9b470d2d6f))
* **ci:** scope npm audit to production deps in publish workflows ([2b48ebf](https://github.com/eFAILution/gitlab-component-helper/commit/2b48ebf02588730e1075b1d2a75cbdcc8c580dbf))
* **component-browser:** restore editor context before component insertion ([28a07c1](https://github.com/eFAILution/gitlab-component-helper/commit/28a07c128e805215d7c778f116a3ee7e58e6519e)), closes [#40](https://github.com/eFAILution/gitlab-component-helper/issues/40)
* **componentService:** complex components in templates/ not parsing correctly ([3368b9e](https://github.com/eFAILution/gitlab-component-helper/commit/3368b9e25cc48666d429074f6a551e12fbfc03b6))
* **componentService:** resolve missing inputs for subdirectory template components ([d24af82](https://github.com/eFAILution/gitlab-component-helper/commit/d24af8296f4ce8d7a5dac43f5ad94e9abd30f33b))
* detect component templates in subdirectories (templates/*/*.yaml) ([9ec311b](https://github.com/eFAILution/gitlab-component-helper/commit/9ec311b2d14af13d3022feb0d8811f28acaed51e))
* **pre-commit:** run tests after compilation in pre-commit hook ([d98b099](https://github.com/eFAILution/gitlab-component-helper/commit/d98b099a196dae63082047eba06d4f53f9f8ac9d))


### Features

* **tests:** add comprehensive e2e catalog pipeline tests; fix CI workflow ([4ccfec9](https://github.com/eFAILution/gitlab-component-helper/commit/4ccfec9f9c53d1400ccc766ce1dcf33f9fd6753b))

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.6.0] - 2025-09-24

### ✨ Features

- feat: add comprehensive tests for editExistingComponent functionality
- feat: enhance hover source information with clickable links
- feat: update logging behavior and add autoShowOutput configuration option

### 🐛 Bug Fixes

- fix: address Copilot formatting suggestions
- fix: component descriptions

### 🔧 Other Changes

- Merge pull request #10 from eFAILution/pre-release/0.5.x
- chore: update version to 0.5.2 and add .env to .vscodeignore
- test: reorganize tests and enhance test runner functionality; add new integration and unit tests
- Merge pull request #12 from eFAILution/copilot/fix-d1f604cc-d9d8-4a53-ac6f-73cdf65cf681
- Initial plan
- Merge pull request #11 from eFAILution/copilot/fix-2d49ceda-34e6-4169-97a6-ef574dc0f580
- chore: update test execution instructions in test plan
- Update tests/unit/componentBrowser.generateComponentText.test.js
- Update tests/unit/componentBrowser.transform.test.js
- Update tests/unit/componentBrowser.generateComponentText.test.js
- test: add safety harness for component browser provider refactor
- Initial plan
- Merge pull request #9 from eFAILution/8-output-window-always-opens


## [Unreleased]

### 🐛 Bug Fixes

- fix: prevent output window from automatically opening during extension activation and debugging
  - Added development mode detection to prevent output panel from showing during extension debugging
  - Added `autoShowOutput` setting to control automatic output channel display
  - Replaced console.log calls with proper Logger calls to avoid triggering output panels
  - Output channel now only shows when explicitly requested by user actions, not during initialization
- fix: change default log level to ERROR to reduce noise and improve user experience

### ✨ Features

- feat: add `autoShowOutput` configuration option (default: false) to control output panel behavior

## [0.4.0] - 2025-08-27

### ✨ Features

- feat: implement input parameter hover functionality with detailed information
- feat: add cache update and reset commands; fix detailed view inputs
- feat(gitlabVariables): add support for using CI_COMMIT_SHA ref
- feat: add autocomplete for inputs
- feat: add editing capability for existing components in detached view
- feat: enhance input with selection in detailed view
- feat: include full input details in suggestions
- feat: add component input validation
- feat: add semantic release scripts and configuration

### 🐛 Bug Fixes

- fix: details for version refs showing full readme and template
- fix: inputs being validated when component has unresolved vars
- fix: gitlab pre-defined vars wrongly evaluated using user config
- fix(logger.ts): only info logs are present
- fix(insert): detailed viewer loses editor context

### 🔧 Other Changes

- Merge pull request #7 from eFAILution/feat/pre-release-0.3.0
- chore: copilot review suggestions
- chore: bump version to 0.3.1
- chore: add local release script to bump but not package or publish
- docs(README): add gifs
- docs: update readme with video demos for component features
- chore: pkg lock
- Merge pull request #6 from AstralDrift/feat/component-validation
- refactor: enhance input suggestion handling with QuickPick UI and command registration
- chore: remove remaining outputChannel imports
- refactor: component cache manager to use a logger instead of output channel
- chore(readme): remove changelog section


## [Unreleased]

### ✨ Features

- feat: add semantic release scripts and configuration

### 🔧 Other Changes

- Add manual release script with dry-run support
- Add GitHub token setup for semantic-release
- Configure Copilot to ignore .env files
- Update changelog with existing release history

## [0.2.0] - 2025-07-15

### ✨ Features

- feat: support instances that require token (#5)
- feat: centralize logging, add log level control, and document all user settings
- feat: add user settings reference and enhance logging throughout the extension

### 🔧 Other Changes

- Implement comprehensive ComponentService performance optimizations
- Add GitHub Actions CI workflow for testing VSCode extension
- Initial plan

## [0.1.8] - 2025-07-09

### ✨ Features

- feat: initial commit for v0.1.8

Initial setup with semantic-release automation.
