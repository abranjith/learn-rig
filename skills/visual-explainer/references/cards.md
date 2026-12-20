# Inspector cards

Call `stage.card({title,sub?,badge?,tone?,rows?,blocks?})` inside base/build. It returns an opaque render-scoped ID for shape `on`; identical cards deduplicate. Never persist these IDs between builds. Static rows are `[label,value]` strings. Live rows are `{label,value:{channel:'rpm'},unit:'rpm',decimals:0}`. Badge is `{text,tone?}`. Compute card and picture values from the same model.

| Block type | Data |
|---|---|
| p | `text` paragraph with safe markup |
| code | literal `text`, optional `language` |
| hex | even-length `hex`, optional byte-index `hi` and `note` |
| fields | `rows:[[name,value,description?]]` strings |
| table | `columns:[strings]`, matching string-cell `rows` |
| list | string `items` |
| chips | `items:[{text,tone?,style?,sid?,on?}]`; sid targets an active card-bearing shape |
| bytes | `id`, `view:{title,note?,bytes:[0..255],root:{name:'root',children:[fields]}}` |
| msg | `id`, literal `text`, sorted `fields:[{name,value?,desc?,start,len}]` |

All nine types accept optional title. Binary fields use `{name,value,desc?,start,len,children:[]}` with integer byte spans inside parent bounds and no sibling overlaps. Message spans use character offsets. Field activation highlights bytes/text; byte activation chooses the deepest enclosing field. Keyboard activation uses the same selection. Zero-length fields represent empty values. Optional `fieldAliases:{oldName:'0.1'}` maps aliases to child-index paths. The owning shape also declares the alias in `aliases` for URL resolution.

Use `lib.bytes` (plus a domain pack such as [examples/net](../examples/net/index.mjs)) for real encodings. [UDP](../examples/udp/scene.mjs) has a complete binary card; [OAuth](../examples/oauth2/scene.mjs) has message cards. Put exact values and relationships here, while captions explain the current change.
