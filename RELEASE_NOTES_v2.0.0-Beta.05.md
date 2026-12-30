**Fifth beta of 2.0: fixes to notifications and the front page**

This is a beta of the next major version. Updating takes a copy of the database first; going back to 1.5 means restoring that copy.

### Changed
- A list of reports saved without a number of rows shows eight again, as it did up to 1.4.8
- The latest and planned lists of the front page are ordered by what moved last, as the page each opens onto
- Built with updated dependencies and base images

### Fixed
- An announcement is no longer lost when the list of channels cannot be read, nor sent twice when queueing it fails halfway
- The log no longer carries the full address of a notification channel or of a subscribed device
- Turning push notifications off, or signing out, lets the browser go even when the server cannot be told
- Headings are in order on the pages of an organization and of a report
