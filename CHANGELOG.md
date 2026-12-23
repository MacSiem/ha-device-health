# Changelog — Device Health

## 5.4.4 (2026-12-24)

**Changed**

- Busy systems do less work. Many changes at once are now counted together, so the totals and the problem alarm update within about 2 seconds.
- Device history shows states in your language instead of raw values such as "unavailable", "on" or "off".
- Small card sizes: warning and error backgrounds are a little lighter, a cut-off name shows in full when you point at it, and a household member's compact card keeps the same height as an administrator's.
- Household members are told to ask an administrator instead of getting instructions only an administrator can follow.
- The notification settings and the README say that every Home Assistant user can see the Home Assistant notification with the device names.
- The automations created from the card report a battery exactly at the threshold too, and show one notification per entity instead of a growing pile. The preview says how the offline automation differs from the card. Create them again from the card to update existing ones.
- The offline automation created from the card also watches binary sensors, including connection sensors, and no longer the sun, Device Health itself or entities without a device. It still reports only "unavailable". Create it again from the card to update an existing one.
- Creating the automations again keeps what you changed in them (name, mode, conditions, texts, added triggers and actions) and updates only its entity list. A threshold or time you set there stays too, and your own triggers are left alone. In an automation from an older version the card updates its trigger only when it is clear which one that is; otherwise it adds one and says that a notification may be sent twice. If the card cannot check whether the automation exists, nothing is written. The preview shows exactly what will be saved, or says that existing automations keep your changes when it cannot read them.
- The preview says that each entity in the offline automation sends its own notification, and how many entities there are.
- Large installations: with 5000 entities the card spends much less time on each Home Assistant update, and tabs change faster.

**Fixed**

- On a Polish server, the automations created from the card send their notifications in Polish. Create them again from the card to update existing ones.
- After a restart of Home Assistant, the notification with the problems that still last is shown again, without a new message to phones. Before, it was gone, as if everything were fine. A notification you closed stays closed until there is a new problem, also one found while the Home Assistant notification was turned off. After updating, one you closed earlier can come back once.
- A problem that was already reported is not reported again to phones after a restart when its sensor comes back late.
- The notification no longer disappears while the problem lasts: a missing, unknown or unavailable sensor does not count as repaired. If a problem comes back within an hour, the notification in Home Assistant lists it again without a new message to phones. A removed device or sensor leaves the list; a sensor without a unique ID that disappears stays for 24 hours, because it may just be late.
- Changing the entity ID of a battery sensor does not list it twice or send the message to phones again.
- Time without a reading, or with Home Assistant off, does not count towards the 60 minutes offline. The time before it does, so a device that is really offline is still reported.
- Reloading the integration while a phone is slow to answer does not send the message twice.
- The notification is removed when the integration is disabled (also after it failed to load) or removed, or when the Home Assistant notification is turned off.
- A phone that did not get the message is tried again, without repeating it to the others.
- A `notify` service that never answers no longer holds up the other phones, new problems in the Home Assistant notification or saving the notification settings. After 30 seconds it counts as failed and is tried again; the log names the service once. This also applies to the test message.
- Device names in the Home Assistant notification are shown as typed, never as formatting or links. Battery levels are rounded as in the card.
- With the integration added but not loaded, the card no longer opens what an administrator restricted. It says "Device Health is not loaded" and what to do. This includes a restart with the integration disabled, when the card comes from its Dashboard download. Without the integration that card works as before.
- A damaged file with the feature access settings no longer opens access. The settings come back from a copy the integration now keeps; without a copy access stays closed until an administrator saves them again under **Feature access** in the card. If a damaged file was already set aside by Home Assistant and the settings were never saved again, access is closed after this update until they are, and **Settings → System → Repairs** says what to do.
- A file with the feature access settings that is valid JSON but not valid settings is treated as damaged too: access stays closed and an administrator can save the settings again in the card.
- Only valid feature access settings are copied and brought back. The copy is updated after the settings are saved. If it cannot be updated, it is deleted; if that fails too, the previous settings are written back and the card says that nothing was saved. Only when the settings file was damaged before, the new settings stay, the log has a warning, and until the next start an older copy could still come back if the file is damaged again.
- If the copy cannot be written while you remove the integration (for example a full disk), the settings file itself is kept as the copy, so adding Device Health again does not bring back older settings. Only if that fails too, an older copy stays and the log has a warning.
- Saving **Feature access** is confirmed by reading the file back. If it could not be written (for example a full disk), the previous settings and their copy stay as they were, so a failed save does not open access. Only if the file cannot be read back at all, the new settings may already apply although the card says they were not saved. The card says "Settings were not saved. Check the free disk space and the Home Assistant log, then save again." and keeps your choices.
- **Notification settings** say "Saved." only after the settings were read back from the disk. Before, a full disk also gave "Saved." and the old settings came back after a restart. Now the card says that the previous settings still apply and what to check, and keeps your choices. If the disk does not answer within 15 seconds, the card says "The save is not confirmed. If the disk still finishes it, the new settings apply after the next check." A write that ends late never replaces settings saved after it.
- A notification or access settings file put back from a backup while Home Assistant is running is read instead of being silently overwritten. A notification file that cannot be used is kept as a `.corrupt` copy.
- When a `notify` service fails, the log names the service and the kind of error, without details that could quote the message; those are in the debug log.
- One failed check of access no longer closes the card; a second one in a row does. Notification settings that are not saved yet survive it, and saving **Feature access**.
- Small card sizes no longer say "No diagnostics access" when access could not be read, or "Loading…" forever when the device list fails. They say "Could not read" and try again by themselves.
- **Alerts** no longer shows an empty page when the number of alerts drops.
- "Saved, but the test could not be sent" instead of "Settings were not saved" when only the test fails, and the button no longer stays on "Working…" when access changes meanwhile.
- Choices in **Feature access** that are not saved yet survive a change of tab.
- Keyboard focus stays in place after saving, changing the page or a filter, and hiding an alert, and the text cursor stays in place while you type user IDs.
- An entity set in the card that does not exist is named in every card size, unless Device Health is not loaded, which is then said instead.
- An area set in the card that no longer exists is named in every card size, with where to change it. Before, the card showed 0 devices under "All areas".
- Long names without spaces no longer widen the page in **Network**, the alert history, the area breakdown and the area list.
- An answer from Home Assistant no longer moves keyboard focus into the card when you are already typing elsewhere, and the **Feature access** buttons are off while their request runs.
- Half-width buttons and tiles show the whole status, on two lines when it does not fit, for example "No problems found" on a phone.
- A card whose device list failed to load reads it again as soon as access opens again. Before, it could stay on "Loading…" until the next update of Home Assistant.
- The YAML preview of the automations is high enough to read. Before, it showed two lines.
- The result of the notification test says "notification in Home Assistant" instead of "persistent_notification", and the **Feature access** buttons, the battery counts and the support link in the sidebar panel have space around them.
- Polish: the battery counts say "Na poziomie progu lub poniżej".
- Polish: the messages name the reload command as Home Assistant does, "Wczytaj ponownie".
- The README says correctly what stays after removing the integration and how to delete it.
- If setting up Device Health fails partway, it no longer leaves unfinished entities or a card resource behind.
- Battery and signal values, status labels, the active tab and highlighted buttons have stronger contrast in the light and dark theme, so they are easy to read.
- Holding Enter on a button acts once. Before, **Save** and **Save and send a test** in the notification settings ran again and again, also to phones, and a window opened with the keyboard closed at once. The same goes for the space bar on a small card.
- A second tap on the same spot within 0.6 seconds no longer saves or sends the test again, and no longer closes the window that a small card has just opened.
- Keyboard focus moves to the next control after you close the tip or the support line, or retry the device list.
- Polish: "Dodaj do mojego pulpitu" and its window say "pulpit", as Home Assistant does, instead of "dashboard".

## 5.4.3 (2026-12-16)

**Added**

- Notifications out of the box. When a device is offline for more than 60 minutes or has a low battery, Device Health shows one Home Assistant notification that lists the devices. It is replaced when the list changes, never duplicated, and removed when every device is fine again. Many problems at once (for example on the first install) are still one notification.
- A problem is reported once: a device that keeps dropping out, or a battery around the threshold, is not reported again until it has been fine for an hour, and a restart does not report the same problems again.
- **Alerts → Notification settings** (administrators): turn offline or low battery notifications on or off, turn the Home Assistant notification on or off, choose phones or other `notify` services and send a test notification. A missing service is skipped with a warning; one failing phone does not stop the others.
- Unknown totals say why: the entities have the attribute *Why the value is unknown* (no connection sensors, no battery sensors in %) with what to do, and the small card sizes show the reason under the value.

**Changed**

- Household members see the automation generator and **Notification settings** greyed, with "Only an administrator can …" next to them, instead of not seeing them at all.
- Removing the integration keeps its settings. Adding Device Health again brings back feature access and the notification settings (before, feature access went back to the defaults).
- Tapping **Save** in Feature access or the notification settings twice sends one request.
- The availability in the device summary shows "— (no device reports its connection yet)" instead of "N/A".
- The card's own low battery threshold (`battery_warning`) now defaults to 20 % instead of 30 %, the integration's default. With the integration installed, the threshold from the integration options takes precedence over `battery_warning` in the card YAML; when they differ, the card editor tells administrators that the card's value is not used and where to change the integration's threshold.

**Fixed**

- The card variant list next to *Add to my dashboard* is now in your language (Kafelek, Kompaktowa, Pełna in Polish) instead of always English, and offers the same four sizes as the card editor (Button was missing).
- One low battery threshold. With the integration installed, the card, its small sizes and the editor preview count low batteries with the threshold from the integration options (Settings → Devices & services → Device Health → Configure), so "devices need attention", the problem count, the entities and the notifications agree. Before, the card used 30 % and the integration 20 %. The card on its own now also defaults to 20 % (`battery_warning` still changes it there). The notification still reports an offline device only after 60 minutes.
- Times in **Devices** and in the Recorder history use the same short format as the alerts, without "GMT+1". A time that occurs twice when the clocks go back still shows its offset.
- On a 12-hour clock times show the hour like Home Assistant ("5:22:30 PM", not "05:22:30 PM"); 24-hour times stay "17:01:05".
- **Selected users** in Feature access are chosen by name from the Home Assistant users instead of typing user IDs. If the list cannot be read, the card says where Home Assistant shows the IDs.
- The notification test button is now **Save and send a test**: it saves the settings shown first, because the test goes to the saved settings.
- Polish: "nieznany" and "niedostępne" instead of the raw "unknown/unavailable", "Urządzenia Bluetooth" instead of "Bluetooth Urządzenia", and the card picker describes the card in Polish.
- Alert times in **Alerts** and the alert history come from Home Assistant (when the entity last changed), not from the clock of the phone or browser, so a phone with a wrong clock no longer shows a wrong time.
- Offline detection, "for X min" and the history period are counted in Home Assistant time as well: a phone clock set hours ahead no longer reports a device offline too early, one set behind no longer reports it too late, and a quiet system with no updates keeps counting.
- Alert times are shorter: in your Home Assistant language and time zone setting, without "GMT+1", and only the time for an alert from today.
- A long battery name in **Batteries** wraps to two lines instead of being cut off, and the full name shows when you point at it.
- Integration options (Settings → Devices & services → Device Health → Configure): the low battery threshold is a number box with "%" (1–100) instead of a slider that did not show its value, its description says it applies to the entities, the notifications and the card (instead of the card's `battery_warning`), and the step is titled "Device Health settings" instead of "Device totals". A saved threshold is kept; a saved 0 shows as 1 and stays in force until you save.
- After the integration reloads (saving the options, a restart of the integration) the notification still shown is updated when the list of problems got shorter, and removed when no problem is left. Before, it kept the old list: after lowering the threshold from 30 % to 20 % it still said "(4)" and listed a battery at 29 %. The same problems after a reload are still not reported again, and phones get nothing new.
- The threshold field in the integration options shows "%" once, as the unit of the box, not also in the label.


## 5.4.2 (2026-12-07)

**Changed**

- Nothing to migrate. A Dashboard (card-only) install from HACS keeps working and keeps getting updates; adding the integration is optional and needs no further steps.
- With both installed, the card loads from exactly one of them: the newer copy, and the integration's copy when both have the same version. The integration settles this at start-up and again whenever dashboard resources change, so removing, updating or downloading the Dashboard entry again in HACS needs no restart and no repair. A resource is switched in place (same entry), and only at the integration's own path, `/hacsfiles/ha-device-health/ha-device-health.js` or `/local/community/ha-device-health/ha-device-health.js`; copies at other paths are left as they are. A resource the integration created itself is still the only one an unload deletes.
- With YAML-managed resources (or without a resource collection) the integration now loads the card: nothing is edited, and the card is added as a frontend module when the resources list no copy that can load, also after the Dashboard entry is removed while Home Assistant runs. Before, the card had to be added by hand.
- Removing or disabling the integration hands the card back to the Dashboard entry if it is still installed, instead of removing the resource.
- Feature access for household members works as before: with the integration the server applies it, the card on its own has none.

**Removed**

- The repair *Switch the Device Health resource*. An existing one is removed when Home Assistant starts.
- The migration notices in the card (card-only and double-load).
- The README migration steps, replaced by *Nothing to do when you update*.

## 5.4.1 (2026-12-07)

- Tapping the button, tile or compact card always opens the full card in a window and never enlarges the card in place. The window shows the title once, in its header; keyboard focus stays inside it, the dashboard behind it cannot be reached, and Esc returns focus to the card you tapped.
- The button and tile sizes match bubble buttons: 42 px circle with a 24 px icon, name and value in the dashboard font, the theme's shadow. A very narrow tile shows only the value.
- The sidebar panel on a phone, or with the sidebar hidden, uses Home Assistant's toolbar with the menu button and the title, so the title is no longer shown twice.
- The HACS migration notice is shown only to administrators. With the integration installed and a copy of the card still loading from outside it (for example from HACS Dashboard or a `/local` copy), it names that copy and points to **Switch the Device Health resource** in Settings → System → Repairs; without the integration it says that HACS installed only the card and links to the README migration steps. Each notice is in English or Polish, has a × in its corner and is closed separately, remembered in that browser.
- Moving from the Dashboard install to the Integration has no downtime: the repair **Switch the Device Health resource** points the existing HACS resource (`/hacsfiles/ha-device-health/…` or `/local/community/ha-device-health/…`) at the integration's copy in place, so cards never lose their module, and afterwards removing the Dashboard entry in HACS deletes only its files. Other paths and YAML-managed resources are left to the administrator, an outdated `?v=` on the integration's resource is updated at start-up, and removing the integration also removes its resource.
- Polish labels use sentence case ("Stan urządzeń", "Wszystkie urządzenia", "Szukaj urządzeń…"), the grouping button says "Group by area" / "Grupuj według obszaru", and the battery summary uses proper plural forms ("2 urządzenia wymagają uwagi", "1 device needs attention").
- The tabs are a tab list for screen readers; the arrow keys, Home and End move between them.
- Percentages and decimals follow the Home Assistant number format ("91,8 %" in Polish), the panel toolbar shows the tool's name in the Home Assistant language, and the status distribution lines up its labels, counts and bars in columns that fit a phone screen.
- Lower CPU use on large installations: a Home Assistant update no longer serializes the relevant states, and the device and entity registries are no longer re-read every five minutes while their live updates are subscribed.
- A list you have open in the card, such as **Show**, stays open during a background update, and an update that changes nothing leaves the card untouched.
- Household members (non-admin users) get the card from the integration without any administrator request; administrator actions and **Feature access** are hidden for them instead of shown disabled.
- The README explains how to install the Integration while HACS lists Device Health as a Dashboard, and how to migrate from the Dashboard install with no downtime (or through HACS only, with a short break); card settings carry over, and access settings are kept by the integration on the server.

## 5.4.0 (2026-12-06)

### Card

- New **button** size: one row with the number of devices that need attention,
  for example "3 problems · 2 low batteries". It turns amber or red from the same
  health model as the full card. The existing **tile** and **compact** sizes now
  share the HA Tools layout: the tile has a fixed height and every size follows
  the Sections grid.
- `appearance: card | flat | pill` for the small sizes, plus hold and double-tap
  actions.
- By default a tap opens the full card in a dialog. `tap_target: more-info`
  opens the Device Health entity you choose, or the **Problem** sensor when the
  integration publishes it and you chose none.
- The visual editor sets the size, appearance, tap action, area and the battery
  warning and critical thresholds.
- Cards without `variant` look and behave exactly as in 5.3. Existing
  `compact: true` and `tap_target: inline | panel | path` settings keep working.

### Integration

- **Low battery threshold** option (default 20 %) for the integration
  entities.
- Device totals are now published as entities by default, so you can use them
  in your own buttons and automations: **Problem**, **Offline devices**,
  **Devices with low battery** and the new **Devices with problems**
  (`sensor.device_health_problem_devices`), **Last refresh**
  (`sensor.device_health_last_refresh`, diagnostic) and **Refresh now**
  (`button.device_health_refresh`). They hold counts only, never device names
  or IDs. Existing entity IDs and unique IDs do not change.
- The option is now called **Publish device totals as entities** and an
  administrator can still turn it off. A choice saved in 5.3 is kept. A 5.3
  installation whose options were never saved publishes the totals after the
  update.
- A user without diagnostics access sees "Totals off · Enable in Device Health
  options" on a small card when the totals are turned off.
- New service `ha_device_health.refresh` for administrators and automations.
  It recalculates the totals and can return them as a response (counts only,
  never device names or IDs).
- Diagnostics download with the options and current totals, without device
  names or IDs.

## 5.3.0 (2026-12-06)

Device Health is now also a Home Assistant integration that ships the same card.
You can keep the Dashboard card or move to the integration; both show the same
card. This release requires Home Assistant 2025.2 or later.

### New: Device Health integration

- Install **Device Health** from HACS as an **Integration**, restart Home
  Assistant and add it under Settings → Devices & services. Setup asks no
  questions. The integration serves the card itself and, on storage-mode
  dashboards, adds the card resource for you.
- Administrators can open **Feature access** in the card and limit diagnostics,
  history and automation actions to the household, administrators or selected
  users. The limits apply inside Home Assistant's own permissions.
- Optional entities for automations: **Offline devices**, **Devices with low
  battery** and **Problem** (`sensor.device_health_offline`,
  `sensor.device_health_low_battery`, `binary_sensor.device_health_problem` in
  every language). They are off by default because anyone who can see
  them sees totals for all devices. An administrator can turn them on in the
  integration options; Recorder keeps their history under its own settings.
- Removing the integration deletes only the dashboard resource it created and
  its own stored settings. Resources you added or edited are never touched.

### Card

- The Network tab draws the signal chart only when at least one device reports a
  measured signal strength; without one it shows the explanation and no empty
  chart area.
- New **compact** and **tile** layouts for small dashboard spaces, with a button
  that opens full diagnostics. New cards from the card picker start as compact;
  existing cards keep the full layout.
- Choose which tabs are shown, the default tab and an area to limit the card
  to, and hide the help text, in the visual editor.
- Devices can be grouped by area and sorted. Unavailable devices and devices
  without any entity state are now counted separately.
- Administrators can preview the card and **Add to my dashboard**. The change is
  saved once and checked, and can be undone while nobody else edits that
  dashboard.
- Recorded history shows which parts of the period Recorder actually covers,
  compares connection observations by calendar week and formats dates like your
  Home Assistant profile.
- Narrow dashboard columns keep every control reachable.
- The administrator notice about the Dashboard transition now says that the
  integration is available and links to the migration steps. It is not shown
  when the card runs with the integration. Administrators who hid the old notice
  see the new one once.
- A compact or tile card set to open the Device Health panel opens diagnostics in
  the card when no such panel exists, instead of an empty page.
- Includes all 4.3.1 and 4.3.2 fixes, such as in-place updates without jumping
  and a single card picker entry.

### Upgrading from 4.3.x

- **Home Assistant 2024.1–2025.1:** stay on 4.3.2; 5.3.0 needs 2025.2.
- **Keeping the Dashboard card:** update it in HACS as usual. The resource, your
  cards and their settings stay as they are. Integration features (feature
  access, optional entities) are not available without the integration.
- **Moving to the integration:** you do not get a duplicate card. While the old
  Dashboard resource exists, the integration leaves it in place, does not add
  its own and shows the repair **Migrate the Device Health dashboard resource**.
  Remove the Dashboard installation in HACS (or the old resource), submit the
  repair and refresh the browser: the integration then registers its own
  resource once. Dashboard card configurations are never edited.
- **YAML-managed resources:** the integration does not change them. Replace the
  old Device Health entry with `/ha_device_health/ha-device-health.js?v=5.3.0`
  and `type: module` yourself.
- Preferences stored in the browser (selected tab, dismissed help and support
  link) carry over. There is no other data to migrate: live alert history and
  dismissals stay in card memory as before, and recorded history comes from
  Recorder.

## 4.3.2 (2026-12-05)

- When only times or values in the device table change (for example "last seen"),
  just that text is updated; the table and the phone list are not rebuilt.
- Sensor updates refresh only the open tab, and only when something visible
  changed. Scroll position (page, table and lists), focus, cursor position,
  unsaved choices and opened details stay in place, so the card no longer jumps.
- Lower background work on large installations: each update checks only the
  entities and attributes the card displays, and the theme is re-read only when
  the Home Assistant theme changes.
- Long device names in the Alerts tab wrap within the alert row on narrow
  phones instead of running off the card; button and tab labels wrap between
  words.
- On a dashboard, switching tabs no longer changes the browser address, so
  other cards on the same view and existing address parameters are unaffected.
  As a sidebar panel the address still records the selected tab and now keeps
  its query parameters.
- The card appears only once in the card picker even if its resource is loaded
  twice.

## 4.3.1 (2026-11-26)

- Inform administrators in Polish or English that the Dashboard listing will be
  removed after a transition period and succeeded by an Integration. Update the
  current card as usual; its settings remain. The date and migration instructions
  will be announced later. The notice can be dismissed locally in the browser.
- Keep the existing Dashboard installation and Home Assistant 2024.1 minimum.

## 4.3.0 (2026-10-13)

- Add explicit 7/30-day recorded history per device from Home Assistant Recorder, with source dates, retention/coverage caveats, missing sources and bounded reads. State history survives card recreation under HA retention rules.
- Show battery percent and voltage on separate interactive charts with a matching Data view, keyboard selection and observed availability, connection and low-battery episodes. Battery episodes use the displayed current warning threshold. Missing states never become zero or invented uptime.
- Keep source freshness independent of reduced availability events: a later valid measurement remains the last actual record even when availability is unchanged.
- Adapt tabs, device records and controls to the card width; retain details and actions in narrow Sections, preserve focus and editor values, and improve touch targets and dialog contrast.
- Show durable, localized automation outcomes: Success, Partial, Unconfirmed, Error and Not checked. Prevent duplicate/pending writes, clear results when account, role or Home Assistant instance changes, and keep raw server errors out of the card.
- Require percent units for battery-level summaries and generated percent thresholds. Voltage history remains available separately.

## 4.2.9 (2026-10-09)

- Restore router/connection tracker offline detection without treating GPS absence or ordinary switch off as failure. Resolve conflicting connection evidence conservatively and measure the delay from the last disconnected link.
- Skip unavailable, unknown and malformed signal readings; use valid sibling RSSI readings or numeric attributes, and refresh weak-signal alerts on ordinary attribute updates.
- Offline alerts appear when their configured delay expires, even if no other sensor changes; the pending deadline is cancelled when the card is removed.
- Structured Home Assistant save errors show a readable message or HTTP status, with Polish and English fallback text.

- Classify devices from Home Assistant registries: Bluetooth and Zigbee remain separate; Wi-Fi requires explicit evidence. Count registered physical devices once and show unlinked entity states separately. Refresh on registry events and ordinary state or attribute updates.
- Accept finite 0–100 battery levels from battery device classes or battery names with percent units. Preserve decimals and zero; exclude quantity helpers, humidity and malformed values. Summaries and alerts count each physical device once while individual readings remain visible.
- Keep continuous incidents once in history. Acknowledgement lasts until recovery; a later incident can alert again. Wait for registry identity before creating history or displaying physical alert counts; show loading/errors with explicit retry.
- Measure offline alert delay from connectivity failure. Keep devices without current state unknown, and show unknown elapsed time for invalid dates.
- Preserve background notifications with an explicit administrator preview and Create action. Prevent duplicate writes and stop further writes after account/role changes or disconnect. Display partial-save/reload errors and disabled, unavailable or unknown automation states. Use notification service calls compatible with HA 2024.1.
- Apply configured battery thresholds consistently to colors, summaries, alerts and the generator, including zero and boundary values. Normalize invalid thresholds and refresh alerts immediately after configuration changes.
- Sort the device table by name in both directions through a keyboard-accessible button. Keep the sorting button focus and the current page through ordinary HA updates.
- Keep modal keyboard focus inside the preview, support Escape before saving and return focus to its opener. Preserve YAML, caret, editor drafts and search selection through ordinary updates and language changes.
- Translate first-run guidance, status, network groups, editor, preview, alerts and pagination in English and Polish without changing authored names, models or generated payloads.
- Keep the support link compact, optional and administrator-only, with remembered dismissal and `show_support: false`.
- Document registry evidence, history lifetime, local browser preferences, manual/HACS resource cleanup and the limits of generated background notifications.

## 4.2.8 (2026-08-28)

- Isolation: Bento CSS is component-local and cannot be captured from `window.HAToolsBentoCSS` by load order.
- Isolation: persistence is now card-local, removing `window._haToolsPersistence` load-order coupling while retaining existing localStorage keys.
- Security: remove the suite-wide DOM/shadow-root injector; intro and support UI now render only inside this card.
- Security: normalize non-string values before inherited escaping and harden search/status/alert attribute sinks.
- Lifecycle: cancel deferred renders and scroll restoration on disconnect; add isolation/XSS runtime tests.

## 4.2.7 (2026-07-18)

- Fix (UI): the small accent dot before section titles no longer detaches from the title text (it was pushed to the opposite edge by the header's flex space-between); it is now pinned next to the title.

## [4.2.4] - 2026-07-12

### Fixed
- `_drawSignalChart` now guards against a null 2D canvas context (`getContext("2d")` can return null); previously only a missing canvas element was handled.

## [4.2.3] - 2026-06-26

### Fixed
- Battery Health no longer counts Battery+ / Battery Notes helper entities (e.g. *_battery_type, *_battery_quantity) as battery levels. A sensor counts as a battery level only when device_class is "battery" or unit is "%" and the value is 0-100. Fixes #1 (devices wrongly shown at ~2%).

## [4.2.2] - 2026-06-15

- Theme: dark/light now follows the active Home Assistant theme (luminance of --card-background-color) instead of OS prefers-color-scheme.


## [4.2.1] - 2026-06-15

- Theme: dark/light now follows the active Home Assistant theme (luminance of --card-background-color) instead of OS prefers-color-scheme.


## [4.1.3] - 2026-05-12

### Fixed
- Removed Google Fonts CDN @import (1 occurrence(s)); now uses system font stack with Inter as the preferred locally-installed face.
- Normalized bare `font-family: "Inter", sans-serif` declarations to a complete cross-platform system stack.
- Privacy section in README: claim now matches behaviour (no CDN dependencies).

All notable changes to **Device Health** are documented here.

## [4.0.0] - 2026-05-10

### Major
- **Split from `MacSiem/ha-tools` monorepo** into a dedicated standalone HACS plugin.
- Bundled Bento Design System CSS inline — no shared dependency required.
- Inlined `_haToolsEsc` XSS sanitizer.
- Persistence keys migrated to per-tool namespace `ha-device-health-…` (clean break — old data under `ha-tools-…` is **not** migrated automatically).
- Donation/support footer added to the panel.
- Cross-tool discovery banner removed; each tool stands on its own.

### Compatibility

- Home Assistant ≥ 2024.1.0
