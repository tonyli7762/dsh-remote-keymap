# Reddit post draft (r/GoogleTV, r/selfhosted, r/DeepSeek)

**Title**: I made a plugin that turns a Google TV remote into a dictation keyboard for a browser app

**Body**:

If you have a Chromecast / Google TV remote lying around, it can type for you.

I built a small open-source plugin for DeepSeek Harness (a coding agent with a web UI) that binds the
remote's keys to dictation and editing:

- Home = start/stop voice input (dictation via the page's mic)
- OK = send
- Back = delete one character
- D-pad = caret movement / scroll; at the start of the draft, Left jumps to the session list;
  at the end, Right opens the right-hand panel

Time saved (estimate): typing 60 Chinese characters with a D-pad takes ~10–12 minutes; dictating them
takes ~1 minute.

The plugin body is plain JS and installs on Linux, Windows and macOS. On Linux there is an optional
local daemon that reads `/dev/input` (with EVIOCGRAB) so key names are exact and not swallowed by input
methods.

Caveat: the remote's black Assistant button sends no key events at all (verified: no evdev event, no
notification on any vendor GATT characteristic), so use the Home key instead.

```bash
dsh plugin --profile web add dsh-remote-keymap
```

GitHub: https://github.com/tonyli7762/dsh-remote-keymap
Market: https://awesome-dsh-plugin.com/p/tonyli7762/dsh-remote-keymap/

MIT, free, no telemetry.
