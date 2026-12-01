# Native screenshot provenance

Captured on 9 October 2026 from a real Home Assistant staging instance, using
HACS to upgrade public v4.2.8 to source commit
`00b49e83f663c0ac462dc8258d50a65279a34987` (unreleased v4.2.9).
The normally cached browser module was compared byte for byte with that commit.

All displayed devices, labels, battery readings, connectivity changes and
network addresses are synthetic QA fixtures. The table is filtered to QA
Device 0–2. Battery readings are 10.9%, 30%, 64% and 80%; the Network view reads
−68 dBm from a real staging state attribute, with two Wi-Fi devices and one BLE
device. These images contain no household data.

Images are unedited whole native browser screenshots, captured after the view
settled. Light frames use English; narrow dark frames use Polish at 390 CSS px.
The following card remains visible as a layout boundary. Staging was restored
from its complete pre-test snapshot and independently checked afterwards.


The eight overview frames above retain their original source commit and cover
unchanged rendering, locale, role and layout behavior. On 9 October, the two
registry extractors were corrected in source commit
`7e4d1b4505b9117aeb1200e7bcb4cfec8c4ee10a`; the overview images are not evidence
for those changed extraction paths.

`review-router-connectivity.png` and `review-rssi-fallback.png` are unedited
whole native AX screenshots from this newer candidate. The first shows a router
tracker disconnected while a GPS tracker away from home and a device with one
live connection remain online. The second shows a real synthetic −95 dBm
attribute fallback after unavailable or malformed signal readings. Both use
English and a light theme; all names and addresses are staging fixtures.

The same native session observed the router's autonomous offline alert after
60.109 seconds, its recovery on `home`, valid sibling RSSI despite a damaged
first entity, ordinary attribute recovery from −95 to −55 dBm, and unknown
signal without a fabricated zero. A normal reload loaded the exact candidate
JS. The complete CURRENT snapshot was restored and independently verified;
these targeted checks do not repeat the already qualified full UI matrix.

## 5.3 candidate summary frames

`device-summary-en-light.png` and `device-groups-pl-dark.png` are unedited
native Home Assistant screenshots from the isolated targeted visual QA on
1 December 2026. They use only the synthetic Device Health fixture. The source
commit is `34444bc160fa663cfcef28fb34e13b99d66984ea`; both the root Dashboard
asset and Integration asset had SHA-256
`629c71c1ab23a267df0451ef295d52d13306854863718dc2d37ecb8970683312`.

The English light image is a 1280 CSS-px Sections-12 view; the Polish dark
image is a 390 CSS-px Panel view. Both targeted cases passed, preserved the
fixture after the run, and the isolated container exited 0 without OOM. The
frames cover summary counters, area grouping, sorting, focus/scroll retention
and no host overflow. They are evidence for the candidate UI only, not for HACS
availability or the 27 December release decision.


## Recorded history in 4.3.0

`history-chart-light.png` and `history-episodes-dark.png` were captured on
13 October 2026 in Chrome from actual Home Assistant 2026.10.1, as a non-admin
QA household user. The served card is source commit
`bca1786f8e0a7f6abe14ec0bfa8c259484b6e4b5`, SHA-256
`b5a3df20fe66d519d8a703bff9f7801451651ec0994793221687c3179c3b07da`.
The images are unedited whole native viewport screenshots. Only synthetic
QA data and the dedicated test account are visible.

The Recorder sequence was generated through the test integration at actual
wall-clock times: 80, 20, 15, unavailable, unknown, 0, 45 percent, then 3.2 and
3.0 volts and 45 percent. Records were not backdated. Accordingly, the samples
cluster at the end of the selected seven-day range. The light frame shows
selection of 80 percent with its exact source time. The dark Polish frame shows
the observed low-battery episode and a separate entity-availability episode,
with recorded recoveries and the currently configured 30 percent threshold.

The same card was installed by actual HACS upgrade from public 4.2.9 and by a
fresh HACS install after removal on Home Assistant 2026.9.4. File, gzip, HTTP
content and a single resource were checked against the candidate. Twelve seeded
Recorder records and the full dashboard survived a restart unchanged. Native
Sections with one, two and three columns were checked at 100% and actual Chrome
200% zoom. The original staging snapshot was restored with 2,716 matching file
hashes, its original directory inode, dashboard and resource list, followed by
independent API and Chrome readback.
