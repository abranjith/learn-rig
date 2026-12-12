---
status: draft
generated:
  by: hand
  at: 2026-12-11T00:00:00Z
sources: [s2, s3]
aliases: [virtual machine]
---

:::mapping
::map[Both are stateful, rule-based filters for traffic to a machine.]{#m1 from="Network security group (NSG)" to="Security group" cite="s2 s3"}
:::

:::false-friends
- An NSG can attach to a subnet; a security group attaches to network interfaces only.
:::

:::breaks
NSGs have deny rules and priorities; security groups only allow, and the order of rules does not matter.
:::
