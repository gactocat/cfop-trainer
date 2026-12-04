# Smart cube captures

Traffic captured from real cubes, from the `captures` folder of
[smartcube-web-bluetooth](https://github.com/poliva/smartcube-web-bluetooth)
(MIT, `LICENSE-smartcube-web-bluetooth.txt`), trimmed to the notifications,
reads and writes and the turns, states, battery and model recorded with them
(gyro events dropped). `moyu32-MY33.json` keeps only the capture's second
connection. `scripts/verify-smart-cube-protocols.mts` replays them.
