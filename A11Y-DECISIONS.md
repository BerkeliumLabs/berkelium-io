# A11Y Decisions Log (Pattern Memory)

## Decisions

- **Remote installer consent modal** → `AlertDialog` (`role="alertdialog"`), initial focus on the safe **Decline** action, `Escape` declines — prevents accidental remote script execution per APG. (2026-11-29)
- **Bootstrap status vs. high-volume log** → standing `role="status"` region for phase changes + `aria-live="off"` scrollable log region (`tabIndex=0`) — avoids screen-reader flooding during streaming installs. (2026-11-29)
