# Code signing policy

Shelf is preparing to use SignPath Foundation for its Windows installer. Check the
[release notes](https://github.com/MohamedChebbi123/SHELF/releases) for the signing status of each release.
For releases signed through the Foundation, the following attribution applies.

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by
[SignPath Foundation](https://signpath.org/).

## Signing and review

- Author and maintainer, reviewer for outside contributions, and proposed signing approver:
  [Mohamed Chebbi](https://github.com/MohamedChebbi123).
- GitHub Actions builds the Windows installer from a tagged commit. Each Foundation signing request
  requires manual approval before the signed installer is published.
- The Foundation signature covers the Windows installer. Check its **Properties → Digital Signatures**
  in Windows to see the publisher.

## Privacy policy

Shelf stores and processes library documents, annotations, OCR results, and settings locally. It has no
account requirement or telemetry. Optional update checks are off by default. When you check for updates
or enable automatic checks, Shelf contacts GitHub to check for releases and, where supported, download
updates. GitHub handles ordinary request information such as your IP address. Your library content is
kept on your device. Opening an external link uses your browser and connects to the destination you select.

[GitHub General Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)
