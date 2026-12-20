# Aether Helio

Phone photocell in the Aether series. Two light cells become two MIDI control-change messages.

Open the published page in Safari or Chrome. The picture from the camera never leaves the phone. Only MIDI does, and only after you press **Send MIDI**.

Settings you change are kept in that browser. They survive a reload. They are not shared with anyone else who opens the same link. The light source and **Send MIDI** start again each visit: Bench, and not sending.

## The two cells

The amber rings at the top are the cells. The number in the ring is the CC value about to be sent, from 0 to 127. Under the name:

- **CH** and **CC** are the MIDI address for that cell.
- **Raw** is the light reading, 0 to 100, before calibration.
- The second percentage is that reading after calibration, sensitivity, curve, and slew.

Tap a ring to focus that cell. Calibration, scale, channel, and CC all edit the focused cell. A focused ring has an amber outline. A muted cell is dimmed and is not sent.

The names change with the source:

| Source | Cell 1 | Cell 2 |
| --- | --- | --- |
| Bench | Cell A | Cell B |
| Camera | Left | Right |
| Sensor | Level | Delta |

**LIVE** in the corner means MIDI is being sent. **IDLE** means the meters are moving and nothing is leaving the phone.

## Source

**Bench.** No camera. Drag a ring up or down, or use the fader under it. This is the stand-in for the sensor. Cell A starts near 28, Cell B near 66, until you move them.

**Camera.** The lens is the photocell. Left half of the picture is one cell, right half is the other. Cover one side, then the other.

- **Front** uses the screen-side camera and mirrors the picture so Left and Right match what you see.
- **Rear** uses the back camera and does not mirror it.
- If exposure locks, the phone stops brightening a covered lens back up. If it cannot lock, the phone may still fight you by auto-exposing.

The camera needs a tap and an Allow. The Grok app itself cannot grant it. Use Safari on iPhone, or Chrome on Android.

**Sensor.** Uses the phone's ambient light sensor, in lux, shown under the rings. Most phones do not have this in the browser. If it fails, use Camera.

- **Level** follows brightness.
- **Delta** only moves when the light changes. A steady lamp sits still. A hand wave moves it.

## Send MIDI

**Send MIDI** asks the browser for MIDI, then streams both cells. It becomes **Stop sending**. Sending stops when you leave the page.

Nothing is sent until this is on, a port is chosen, and the cell is **Cell on**. A value is sent again only when it changes. The stream is held to about 18 ms so a bright flicker does not flood the synth.

**Enable**, later **Rescan**, asks for MIDI access and looks for ports again. Plug the interface in after enabling. A class-compliant port shows up without a driver.

**USB port.** The interface Chrome can see. "No ports yet" means MIDI is allowed but nothing is plugged in. "Enable USB MIDI" means this browser has not been asked, or cannot do USB MIDI.

USB MIDI works in Chrome on Android, with a USB-C adapter, and in Chrome or Edge on a computer. iPhone browsers can run the meters and cannot open the port.

## MIDI out

These apply to the focused cell.

**Channel.** 1–16. Both cells start on channel 1. They can be different.

**CC.** 0–127. The controller number on that channel.

| Preset | Number | Usual job |
| --- | --- | --- |
| Mod | 1 | Modulation wheel |
| Vol | 7 | Volume |
| Expr | 11 | Expression |
| Reso | 71 | Resonance. Cell B starts here. |
| Cutoff | 74 | Filter cutoff. Cell A starts here. |

A preset only sets the number. You can still step to any other CC.

**Cell on / Cell muted.** Muted cells keep metering and are not transmitted.

**Monitor.** While idle, this is the message that would be sent, written as channel, CC, and value. While live, **Last out** is the same, plus how many messages have gone out and the last status byte in hex. A channel 1 CC is `B0`. Channel 2 is `B1`, and so on.

## Calibrate

Each cell has its own dark and bright. The bar shows **Dark**, the live **Raw** dot, and **Bright**.

1. Put the cell in the darkest light you will use. Tap **Set dark**.
2. Put it in the brightest light you will use. Tap **Set bright**.
3. Light between those two points fills the CC range. Outside them, the value sits at the end.

The two points cannot sit on top of each other. The span is kept at least a small gap apart.

**Invert** / **Inverted.** Dark sends high and bright sends low. Off by default.

**Full span.** Forgets the two points and uses the whole raw range again, 0 to 100.

## Scale

Still the focused cell. The order is: calibrate, then sensitivity, then the curve, then slew, then the floor and ceiling.

**Lin.** Even. Halfway through the light is halfway through the CC window.

**Log.** Starts fast in the dark and eases toward bright. This is the default, and the one that behaves most like a photocell.

**Exp.** The opposite of Log. Quiet at the dark end, then it opens up.

**S.** Slow at both ends, quicker through the middle.

**Sensitivity.** 0.5× to 4.0×, in steps of 0.1. Default 1.0×. Gain after calibration. Past full, the reading simply stays at the top.

**Slew.** 0 to 500 ms, in steps of 10. Default 80 ms. How long the value takes to catch the light. **Off** at 0 ms, which is instant. Raise it if the synth sounds steppy or nervous.

**CC floor.** 0–127. Default 0. The MIDI value at the dark end, unless Invert is on.

**CC ceiling.** 0–127. Default 127. The MIDI value at the bright end. Set the ceiling below the floor to flip the direction without using Invert.

## A first patch

1. Stay on Bench. Drag the rings and watch the CC numbers.
2. Switch to Camera and allow it. Cover the left half, then the right.
3. Set dark and bright on each cell.
4. Leave Log, 1.0×, and 80 ms until the gesture feels right.
5. On a computer or an Android phone in Chrome, plug in the interface, tap **Enable**, pick the port, and tap **Send MIDI**.

## Take

Record stores the raw light from whichever source is running: Bench, Camera, or Sensor. It does not store the MIDI, the calibration, or the curve.

**Record** / **Stop.** A take can run for 15 minutes. Stopping replaces the take kept in this browser. Save first if you want the previous one.

**Play** / **Pause.** Playback feeds the recorded light through whatever calibration, curve, sensitivity, slew, floor, ceiling, channel, and CC are set now. Change those while it plays and the MIDI follows. **Loop** repeats the take.

The scrubber moves through the take. **Save** downloads `aether-helio-take.json`. **Load** reads one back. **Clear** forgets the take in this browser.

The last take is kept on this phone after a reload. Sending still needs **Send MIDI** and a port.

## What is saved

Saved on this phone, in this browser: both cells' channel, CC, mute, calibration, invert, curve, sensitivity, slew, floor, and ceiling; which cell is focused; the bench fader positions; the last USB port.

Not saved: Bench / Camera / Sensor, Front / Rear, and whether MIDI is sending. A new visit starts on Bench, Front, and idle.
