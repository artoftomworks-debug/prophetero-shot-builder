# Validation · Prophetero Shot Builder 0.1.0-beta.1

| Check | Result |
| --- | --- |
| Automatic JavaScript tests from the release source | 31 passed with FFmpeg available. |
| Windows launch from a freshly unpacked ZIP | The ordinary START_SHOT_BUILDER.cmd launched a Node background process, which reported a loopback address and no visible main window. The diagnostic shell is optional. The test did not interrupt the existing installation. |
| Setup and persistence | Automated HTTP-handler checks verified the version endpoint, output-directory validation and persistence, and history/draft restoration. |
| Local media | FFmpeg fixtures verified audio bridging, MP4 joining and ordering, trimming, and separate audio and video fades. |
| Companion ZIP | Its Python files parsed successfully and the advertised author-owned node classes were found in the copied package. The sample images are geometric. |
| Archive integrity and contents | The three ZIPs passed archive integrity checks; the Creator Hub release guard passed on the app, source and Companion trees. |
| Browser and real GPU renders | Pending. Local connection from the test shell was blocked, and the in-app browser could not reach the isolated test server. No complete H3 or LTX GPU render or full browser walkthrough was verified. |
| Publication destinations | Civitai direct ZIP eligibility is outside this GitHub release. Consumer-facing browser and GPU validation remain pending. |

Test fixtures are synthetic assets. The Windows Recycle Bin integration is exercised through a simulated action in the automated suite. The three release archives contain no model weights, user history, draft, private media or startup logs.
