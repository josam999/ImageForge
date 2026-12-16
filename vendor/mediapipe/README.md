# MediaPipe, vendored

The face lenses used to load these from jsdelivr and from Google's model bucket at
run time, which meant the lenses needed a connection and the app shipped a
dependency it did not carry. They are here now, at the exact version the code was
written against, so the lenses work with the network off.

- `vision_bundle.mjs`, `wasm/` - @mediapipe/tasks-vision 0.10.14, Apache-2.0 (see LICENSE-MediaPipe.txt)
- `face_landmarker.task` - MediaPipe Face Landmarker, float16, Apache-2.0

Both are Apache-2.0, which is compatible with this project's MIT licence.
