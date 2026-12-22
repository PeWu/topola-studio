# Gramps source compatibility

`source=gramps:<base>` probes `<base>/api/metadata/` once. A base already ending in `/api` uses that API path directly.

| Producer                    | Read contract                                                     | Live actions                                 |
| --------------------------- | ----------------------------------------------------------------- | -------------------------------------------- |
| Legacy Desktop Topola addon | Serves `/` to Viewer, **not** a Studio bridge                     | None                                         |
| Snapshot-only bridge        | Metadata 404, then `GET /tree.ged`                                | None                                         |
| Gramps Web / JSON subset    | JSON metadata and `/api/people/`, `/api/families/`, `/api/media/` | None by default                              |
| Version 1 local bridge      | JSON metadata with the declaration below                          | Only explicitly declared actions on loopback |

Example metadata for a producer implementing the Studio extension (not supplied by the legacy addon):

```json
{
  "tree_name": "Example",
  "bridge": { "version": 1, "format": "json", "events": true, "select": true, "edit": true }
}
```

Set `format` to `gedcom` to read `/tree.ged` instead. Unknown versions and omitted flags grant no live actions. `events` denotes SSE `/events` (`active-person` with `{ "personId": "I1" }` or `db-changed`); `select` and `edit` denote POST to `/select` and `/edit` with that same person payload. Studio resolves validated `https://gramps.invalid/…` edit actions locally, never as navigable session URLs. Session bases stay in the host; do not share the launch URL. A failed metadata request other than 404 is not evidence of a snapshot.

For JSON, search and default-person rows are summaries. Selecting a person requests `extend=all`. Missing event roles default to primary; explicit non-primary references are retained as `GRAMPS_ROLE:<role>` attributes pointing to the shared event ID, not personal facts. Family events keep their own references. Only consistent explicit per-parent relationships are projected as family-wide pedigree. A 404 or empty ID lookup means absence; other failures reject the graph so retry can recover it.
