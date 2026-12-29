**First beta of 2.0: safer accounts and a renewed panel**

This is a beta of the next major version. Updating takes a copy of the database first; going back to 1.5 means restoring that copy.

### Added
- Several notification channels, for the server and for each project, with the deliveries that failed listed to be tried again or dropped
- "Remember me" at sign-in, and a way back from a forgotten password
- The update window shows what the newer version brings and each step of installing it
- The setup shows what will be created before creating it

### Changed
- The panel is renewed: profile, settings, organizations and projects share one layout, and every screen names itself in the browser's tab
- Your password is asked again before delicate actions: passkeys, two-step sign-in, your username, people, roles, team changes and backups
- A new password, a disabled account or turning on two-step sign-in closes the other sessions

### Fixed
- Someone guessing passwords from elsewhere no longer locks the owner out of the account
- A password reset removes the passkeys and push devices of that account
- A saved channel token is not sent to a new address
- A backup over 2 MB can be restored, and a damaged one is refused
- The database is readable by its owner only
- The installer no longer acts as root on files the service can write, and a cut download runs nothing
- Large picture uploads use far less memory
- A failure in a background task no longer stops the server
- Keyboard focus is visible, texts are easier to read and buttons are named for screen readers
- Dialogs, shortcuts, lists and wide screens behave as they should
