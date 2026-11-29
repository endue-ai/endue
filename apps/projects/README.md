# apps/projects

`endue.projects`, project management over every task source, in the community folder format and on the
public SDK only. One `center` surface shows the `task` items of the desk's index (ADR 0032) as one set
of work in six views: Kanban (a column per status), Swimlane (those columns in lanes by a field), List
(grouped rows), Database (a table of chosen fields, sorted by its headings), Timeline (bars from start
to due, milestones, today) and Calendar (work on its due date). Its page takes every colour, font,
size and radius from the theme and every control from the design system (`tests/theme.test.ts`).
Under 560 px (a first window is 328×211) the toolbar folds and the details cover the view (small.css).

Adapters (`ui/adapters/`, ADR 0085) read each source's own record, which its connector keeps whole in
`raw`, into one shape (status and its category, type, priority, assignee, labels, project, sprint,
parent, start, due, estimate, link): Jira issues as its REST API and the Atlassian MCP server return
them, Linear issues from its GraphQL API or its MCP server, Asana tasks from its REST API or its MCP
server, GitHub issues and pull requests as `desk.github` keeps them (open, draft, in review, closed,
merged; the milestone is the sprint and its due date the due). A source is known by its connector's id or its record's shape; any other task connector shows
as the item's envelope says. "To Do" from Jira and "Todo" from Linear are one column.

The app reads but never writes the index: changes go through the task connector's commands. A
connector `acme.jira` provides `acme.jira.task.move { instance, id, status }` (the status as its source
names it) and `acme.jira.task.update { instance, id, due?, start?, priority?, assignee? }` (dates as
YYYY-MM-DD or null, priority 1 to 4 or null, assignee `{ name?, email? }` or null). Dragging a card to
a column, a lane (priority or assignee) or a calendar day, Shift+arrows and the details run them, shown
at once and undone when refused; controls for actions a connector lacks are off, and with no source
connected the toolbar is the views and refresh. Keys: `j` `k` or arrows walk, Enter opens, Escape
closes, Shift+arrows move a column, `1`–`6` views, `/` search, `[` `]` `t` period, `o` the original.

| Permission | Why |
| --- | --- |
| `data:read` (`task`) | List and follow tasks in the index, up to 2000; asked once on a refusal |
| `cmd:invoke` (`*.task.move`, `*.task.update`, `desk.palette.pick`, `desk.connectors.open`) | Act through the connectors; ask for words; lead to connecting a source |
| `shell:open` (`https`); `connector:manage` | Open the original issue in the browser; name the installed task connectors when none is connected (`connector.list`), or say none brings tasks |

Settings: `endue.projects.view`, `.week-start`, `.show-done`, `.columns`. The store keeps the view,
grouping, sort, source, done filter, zoom and columns (`view`), never the work. Eris reads `tasks`, including the current view, and `task { source, id }` as data. She can navigate and filter Projects. Changes to a named task in a tracker wait for review (ADR 0388).

```bash
pnpm exec vitest run apps/projects
cargo run -p desk-cli -- app validate apps/projects
```
