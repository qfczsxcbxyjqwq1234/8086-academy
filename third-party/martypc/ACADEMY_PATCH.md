# MartyPC core source

The two crates here are from dbalsom/martypc at 05c0d088e84ad6bbfac9b3f0d051e7eadefd9f44, under MIT. The local workspace keeps the required library crates. Academy adds byte-port registration and dispatch in marty_core/src/bus/mod.rs and io.rs so a board peripheral can receive real Intel8086 IN/OUT calls. Existing built-in device mappings remain on the upstream path.

Academy 0.6.2 optionally records completed conventional RAM writes on the bus, in order, with address, previous value and new value. The app enables the journal for one step at a time. MMIO accesses keep their original dispatch. The existing Intel8086 core continues to own execution, and the workbench normalizes scalar I/O reads without rewriting raw cycle samples.

The collector-only Intel808x step clears its cycle window at the beginning of each CPU step so completed I/O from prior instructions remains in the history entry that owns it. The validator-feature path is unchanged.
