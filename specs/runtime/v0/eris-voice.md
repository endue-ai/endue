# Eris's spoken replies

The desktop host owns the local voice assets and the person's choice on this computer. Its private
voice operations are available to the main runtime. The browser runtime can omit them.

* Eris hears and speaks the resolved desk language, one of its six (ADR 0493): microphone
  recognition, on the desk's bridge and in a plain page, spoken playback and her default reply
  language. Following the system uses the first OS language the desk has, with English as the
  fallback. A language chosen in Settings takes precedence.
* During system playback, prefer a conversational voice in the requested language.
* A Mac with at least 16 GiB physical memory stages the 0.6B CustomVoice model in the background.
  Only Apple Silicon Macs meeting that memory threshold offer it during a spoken request.
* The first microphone request for each model version offers local synthesis, the system voice,
  or the system voice with future questions suppressed. Both ordinary answers apply to that model
  version. The independent suppression preference survives model updates and manual activation.
* Settings can choose the local or system voice on any supported Mac. Selecting local explicitly
  also starts a missing download. A profile's existing mute still applies.
* The runtime reads status, saves a choice naming the displayed version, starts an utterance with a
  unique ID, and stops that ID. Completion belongs to the same ID. Starting a new turn interrupts
  the old one. The shell verifies the decision and the completed installation before inference.
  After consent, a spoken request may warm the approved helper while the person talks.
* Incomplete transfers, a pending decision, and unavailable inference use the system voice for the
  current reply. Only model files are downloaded. Text and microphone samples stay on the device
  during synthesis. Speech recognition and the conversation's brain retain their existing contracts.
* Eris's Qwen voice is the Aiden preset, a bright male voice, in Korean and English alike
  (ADR 0446). The system voice used before the model is ready prefers a male voice in the language.
* The first-run script plays packaged Qwen recordings, in the desk language, without an installation
  or a voice decision. Personal names and event details stay in the captions of prerecorded
  personalized lines; their recordings are the lines without them.
