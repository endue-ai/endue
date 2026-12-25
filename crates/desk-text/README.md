# desk-text

Text someone else wrote, as the person or a brain reads it: a friend's name, a window's title, the
reason in a question, a routine's mail. One place for the rule on characters nobody sees, which can
turn the words around them, or spell a sentence only a model reads. Layer: Rust, below every other
crate; it depends on nothing.

## Public API

- `hidden(c)`: shows nothing and has no business in a line: zero widths, marks and overrides of
  direction, line and paragraph separators, fillers, tags. Neither the joiners nor the variation
  selectors, which Persian, many emoji and some Japanese names are written with.
- `unseen(c)`: `hidden` or a joiner: for what must be exactly what it reads as, such as a link, a
  host, a command or an id.
- `line(text, most)`: one line that shows all it holds, cut with an ellipsis; empty when nothing of
  it shows. `is_line(text, most)`: whether it is one already.
- `lines(text)`: its lines, a new one wherever a reader may begin one. `seen(line)`: a line without
  what is hidden in it, for text that keeps its tabs and spaces.

None of them takes a control character (`char::is_control`) for text; `seen` leaves tabs.

## Testing

`cargo test -p desk-text --lib`
