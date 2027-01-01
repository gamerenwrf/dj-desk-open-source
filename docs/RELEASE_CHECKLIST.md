# Public release checklist

This is a release candidate, not an announcement or a claim of existing adoption.

- Review ownership and approval of the ISC license; dependency licenses remain separate.
- Review every branch, tag, reachable commit and Git metadata for credentials, personal information and third-party material. Do not rely solely on text-pattern scanning.
- Review repository description, topics, issues and any workflow or deployment integrations before changing visibility.
- Run the documented tests, open the synthetic demo on desktop and mobile, and capture only synthetic screenshots.
- Enable private vulnerability reporting if available; configure repository settings as appropriate.
- Publish only with the owner's explicit approval. Keep the deployed owner workspace, D1 database and secrets private even if source code becomes public.
- Track genuine bug reports, releases and external feedback. Do not invent users, stars or community adoption.

## Privacy gate for each release

Start a new repository from the reviewed source-only snapshot, not a fork or a mirror of a private working repository. Do not copy its Git history, refs, configuration, local database, backups, logs or credentials. Configure a GitHub-provided no-reply commit address in the new repository and enable the platform's email privacy protection before the first commit. Review the public profile and repository settings for identifying information. The public GitHub username and ownership will still be visible.

Run `npm run privacy:check` before committing and review the exact staged files, commit author and committer fields. The scanner reports filenames and categories, not detected values. It cannot prove the absence of all personal data and is not a substitute for manual review. Demo screenshots contain only synthetic records and have no text/EXIF chunks. Never replace them with screenshots of a real installation.
