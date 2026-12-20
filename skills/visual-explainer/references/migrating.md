# Migrate v2 content to v3

Public validate/render require meta.format anime-gen/3 and clearly reject anime-gen/2 with this migration path. Legacy kits and automatic v2 execution are removed. Rewrite the scene as synchronous meta/base/build exports; see the complete [authoring module](authoring.md).

| Previous content | Current destination |
|---|---|
| participants and introductions | Native objects, shape legends and useful keyboard labels |
| protocol messages, data and byte views | Computed shapes plus msg/bytes inspector cards |
| teaching phases and long prose | Short guided snapshots, optional one-line why and cards |
| state/outcome panels and expanders | Actual picture state, facts/code/stack/plot widgets and exact card rows |
| guide/definitions/assumptions/sources | Scene-local terms and one About section |
| variable alternatives | Complete finite Explore controls/states |
| field/term links | Explicit shape aliases, binary fieldAliases or scene-local terms; unknown targets remain harmless |

Keep technical encoders and models; replace presentation contracts. Preserve true bytes/counters and useful failure cases. Give persistent objects stable IDs, deliberate wide/narrow geometry and inspectable computed values. Do not recreate old chrome. [Embedding](embedding.md) documents canonical URLs and compatibility aliases; [cards](cards.md) defines depth blocks.
