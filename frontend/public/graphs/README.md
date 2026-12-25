# Local routing data

Coverage: Dmitrov–Pravdinsky, Moscow region, bbox south/west/north/east
`55.95,37.30,56.48,38.03`. Six profiles: hiking, walking, running, cycling,
MTB, driving. The UI identifies coverage and rejects points outside it.

The default download uses the VK Overpass mirror and retries other public
mirrors on failure. If all attempts fail, the build stops. Supply a complete
saved extract to reproduce a specific version without the network.
Source timestamp and attribution are in manifest.json. OpenStreetMap data is
licensed under ODbL 1.0: https://www.openstreetmap.org/copyright . Generated
routing databases remain subject to that license. Retain attribution when
redistributing them. https://opendatacommons.org/licenses/odbl/1-0/

Reproduce from frontend: `python3 scripts/prepare-routing.py`.
For the exact downloaded extract, use `--extract /path/to/overpass.json`. To pin
a specific mirror set `OVERPASS_URL=https://<mirror>/api/interpreter`.
The builder validates extract completeness and creates FastGraph32 packs plus
little-endian f64 node positions. Versions hash both files with SHA256. A changed
network invalidates the browser cache. Large binary packs are local build assets,
excluded from Git. Prepare them before a standalone frontend production build. Docker and CI prepare
the territory automatically. Their generated manifest replaces the local manifest.

Routing optimizes distance with highway, access and oneway rules. Turn restrictions
are outside this model. Surface classes are unknown where the pack has no
surface data. The extract uses the following Overpass query.

`[out:json][timeout:180];way["highway"](55.95,37.30,56.48,38.03);out body geom;`.
