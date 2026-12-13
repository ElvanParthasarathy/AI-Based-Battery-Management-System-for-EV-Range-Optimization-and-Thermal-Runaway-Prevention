# Thermal advisory evaluation

Open **Analysis → Thermal AI**. The included 100-tree Random Forest is built with `python advisory.py --refresh`. Both the browser and the Python monitor use src/forestData.json. The seven inputs, in order, are voltage, current, cell and ambient temperature, their difference, cell temperature change in °C/s and power. The previous frame must be valid, consecutive and 0.5 to 1.6 seconds earlier.

The demonstration contains 80 training runs and 20 separate test runs. The positive class represents an artificially rising temperature trajectory. It does not establish an actual runaway outcome. Across 280 simulated test intervals, the model detected 138 of 140 positives and generated one false alarm. The comparison rule (slope above 0.15 °C/s) detected 127 and generated no false alarms. The synthetic runs come from the same generator. Neither result establishes field performance.

## Review new data offline

1. Leave the physical lithium cell disconnected. Use previously recorded, instructor-approved monitor data and independently labelled replay traces. Never induce a physical fault to create a label.
2. In a local monitor session, History → JSON exports the accepted frames and events. Store files in a private directory outside the repository. Remove any unrelated personal data. The labelled replay format is the same monitor JSON format. Do not label a simulated export as a physical measurement.
3. Prepare a UTF-8 manifest with these column names. The following names are placeholders. No real recordings are included.

```csv
file,partition,group,first_rise_seq,origin,evidence
normal-a.json,train,bench-a,,monitor,review A
rise-a.json,train,replay-a,18,labelled-replay,trace annotation A
normal-b.json,test,bench-b,,monitor,review B
rise-b.json,test,replay-b,34,labelled-replay,trace annotation B
```

Keep every derivative of a recording in the same group and partition. Each run must have a distinct combination of start timestamp and run ID. Supply the first rising frame number only for a trace with one independently annotated rise through the end of the trace. Leave it blank for normal recordings. Exclude recordings with uncertain or multiple onsets. Both partitions need both classes. Check the number, independence and provenance of recordings manually.

4. Run `python train_hardware.py private-runs/manifest.csv private-runs/candidate.json`. This trains a new model using the specified training runs. It checks held-out runs, rejects duplicate sequences and refuses to overwrite the candidate. Compare the confusion counts against the slope rule. Keep the test partition independent when choosing model settings.
5. After review, close BMS Lab. Copy a reviewed candidate as `research.json` under `%APPDATA%\ESP32 BMS Lab` for the installed app or `data` for the local Python server. Restart. Confirm **Local research model** in the Hardware analysis screen before using its results. Missing or rejected files leave **Simulated training** selected. Simulation always uses the bundled model.
6. Enable the preview only after connecting. Invalid or stale data suppress predictions. USB disconnects and board resets disable the preview. This overlay never sends device commands. Exported predictions record their source. The EV range calculation is a separate energy scenario.

Review the original acquisition conditions before making any comparison. An experimental local model has no automatic approval for physical safety decisions. No hardware validation is claimed.
