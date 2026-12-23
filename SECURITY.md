# Security policy

## Reporting a vulnerability

Please report security problems privately through GitHub's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue. Include the affected page or endpoint, the steps to reproduce and the impact you expect. You will get an acknowledgement within three working days.

Do not test against accounts or data that are not yours, and do not run denial-of-service, spam or social-engineering tests against a hosted Mingrove environment.

## Supported versions

Only the latest commit of `main` receives fixes. There is no hosted release (D-33).

## Security verification

- Threat model and data inventory: [docs/security/threat-model.md](docs/security/threat-model.md)
- OWASP ASVS 5.0.0 Level 1 and 2 matrix: [docs/security/asvs-matrix.csv](docs/security/asvs-matrix.csv), summary in [docs/security/asvs-summary.md](docs/security/asvs-summary.md). CI fails when the matrix is stale or cites evidence that does not exist.
- Design decisions with security impact: [design/DECISIONS.md](design/DECISIONS.md)

The matrix records Pass only where tests or cited files show the control. Level 2 compliance is not claimed until an independent reviewer signs off every applicable requirement.

## Dependency remediation time frames (ASVS 15.1.1)

| Severity of a vulnerability in a runtime dependency or the image | Fix or mitigate within |
| --- | --- |
| Critical, or actively exploited | 2 days; CI blocks the release meanwhile |
| High | 14 days |
| Medium | 60 days |
| Low | Next scheduled dependency update (at least quarterly) |

Development-only dependencies follow the same table when the issue affects the build or test pipeline. Where an upstream release is not yet available, `package.json` `overrides` pin a patched transitive version; current overrides: `mysql2` 3.27.0 (GHSA-f763-mv98-7rv9) and `effect` 3.22.6 (GHSA-7589-6fvf-x4pw), both pulled in by the Prisma 7.10.1 CLI, which only runs for migrations. Remove them when Prisma ships the fixes. CI produces CycloneDX SBOMs for the npm dependency graph and the runtime image, runs `npm audit` and an image scan on every change, and scans the full history for secrets. Exceptions are recorded in the release notes with a reason and an expiry date.

## Secrets

Never commit `.env` files, keys, database dumps or exported member data. Generate development keys with `npm run env:keys`; hosted environments take their secrets from the host's secret store (see [docs/operations/keys.md](docs/operations/keys.md)).
