# UDP in a voice call

Maya sends RTP/PCMU datagrams to Noah. The native timeline separates sending, receipt, application buffering and playback. Guided smooth, loss and late scenarios show silence substitution without UDP retransmission or ordering guarantees. Explore changes packet arrival timing. Inspect datagrams for actual UDP/RTP fields, synthetic payload and IPv4 checksum pseudo-header. Exact lengths, deadlines, counters and buffer state come from the model.

From the `visual-explainer` directory:

```sh
node scripts/validate.mjs examples/udp/scene.mjs --strict
node scripts/render.mjs examples/udp/scene.mjs --out examples/udp/udp.html
node scripts/smoke.mjs examples/udp/udp.html --screenshots output/udp-shots
```

Open the generated page at `udp.html#smooth/1` for smooth playback or `udp.html#late/1` for late packets. Click/touch an object or use Tab/Enter; Escape closes inspection. About and all guided text remain available without JavaScript. Assumptions explain the established one-way session and fixed buffer; setup, RTCP, encryption and congestion control are outside this excerpt. No sound or network service is used. See [delivery](../../references/embedding.md).
