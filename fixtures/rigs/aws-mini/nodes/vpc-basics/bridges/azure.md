---
status: draft
generated:
  by: hand
  at: 2026-12-11T00:00:00Z
sources: [s1, s5]
aliases: [VNet, virtual network]
---

:::mapping
::map[Both are your private, isolated network inside one region.]{#m1 from="Virtual Network (VNet)" to="VPC" cite="s1 s5"}
::map[Both scope addresses with CIDR ranges you choose.]{#m2 from="VNet address space" to="VPC CIDR block" cite="s1 s5"}
:::

:::false-friends
- An Azure subnet can span zones; an AWS subnet sits in exactly one Availability Zone.
:::

:::breaks
Azure lets you edit a VNet's address space in place; an AWS VPC keeps its primary range for life and only gains secondary ranges.
:::
