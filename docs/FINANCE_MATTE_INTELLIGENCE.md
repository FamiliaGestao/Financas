# Finance Matte / Intelligence UX

- Default graphite matte theme; official Stravix logo stays intact. Theme toggle keeps a light alternative and stores only the user's UI preference locally.
- All eight existing intelligence areas preserved. Compact overview, grouped priority order, sticky scrollable tabs, keyboard navigation, direct tab URLs. No new calculations or cross-scope data mixing.
- Paginated collections use the already authorized response: first/last/previous/next, page numbers, size, result counts, selected filters/search. Browser-side pagination reduces rendered elements, not the backend dataset payload. Copilot history starts with the most recent messages; factual cards are no longer silently truncated at six.
- Fixed sidebar retained. No database, financial formula or authorization changes. Preview and isolated regression tests before production.
