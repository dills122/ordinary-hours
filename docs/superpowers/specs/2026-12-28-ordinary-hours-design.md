# Ordinary Hours release design

**Decision.** Give the data engine a name that evokes the small routines people notice in a living painting. Ship version `0.3.0-alpha.4` as `ordinary-hours`. Keep the GitHub repository at `dills122/living-timeline`. This change prepares a local candidate only.

**Compatibility.** Offer `OrdinaryHours` in the offline kit alongside the existing `LivingTimeline` global. Keep the old file names usable, the published alpha.3 links intact and all seed, checkpoint and history identities unchanged. New npm projects import `ordinary-hours`. Existing npm projects may stay pinned or install the package under the old name.

## Approaches

Playroom's release workflow lets the maintainer authorize a release with one version tag. Scorecade's workflow stages every upload for a second approval on npm. The selected Playroom approach fits a single package with browser downloads and allows a rehearsal without publishing.

Only a matching tag on the current main commit may publish a tested archive using GitHub Actions OIDC. Prereleases go to `next`. A separate read-only registry check must succeed before GitHub receives the same archive and the jam files. Leave the first npm registration, trust configuration and all external releases to an authorized release session.
