/* Pufintom P. Gas voice pack for Escape Routes.
   Each line has a file code. If audio/pufintom/<code>.mp3 exists, the app plays your recording.
   If not, the phone's built-in voice reads the text, so the pack works before the MP3s are made. */
window.PUFINTOM = {
  start_route: "Alright, we're movin'. Buckle up, I got a guy who knows a shortcut.",
  start_route_b: "Okay, kid. You drive, I talk. That's how this family works.",
  start_saved: "Ah, the back way. Smart. Nobody's gonna see us comin'.",
  time_saved: "This route saves you some time. You're welcome. I'll send you a bill.",
  shortcut_start: "Here's the escape route. Google don't know about this one.",

  turn_left_500: "In 500 feet, you're takin' a left. Capisce?",
  turn_left_500_b: "Left turn comin' up. Get in the lane like you mean it.",
  turn_left_now: "Left. Now. Don't make me ask twice.",
  turn_left_now_b: "Hang a left right here, kid.",
  turn_right_500: "Five hundred feet, make a right. Nice and easy.",
  turn_right_500_b: "Right turn comin'. Signal. We're criminals, not animals.",
  turn_right_now: "Right turn. Right here. Right now.",
  turn_right_now_b: "Take the right. Trust me, I know a guy on this block.",
  slight_left: "Ease it left a little. Don't make a scene.",
  slight_right: "Little bit to the right. Real smooth.",
  sharp_left: "Sharp left comin'. Hold onto your cannoli.",
  sharp_right: "Sharp right. Hands on the wheel, I'm serious.",
  uturn: "Make a U-turn. Yeah, I know. Just do it.",
  keep_left: "Keep left. The right lane's for amateurs.",
  keep_right: "Keep right, we're gettin' off soon.",
  exit_ramp: "Take the exit. This is where we lose 'em.",
  merge: "Merge in. Nice and polite, we're businessmen.",
  roundabout: "Roundabout up ahead. Go 'round, take the exit I tell ya.",
  straight: "Stay straight. Relax, enjoy the ride.",

  waypoint_reached: "Checkpoint. One down.",
  waypoint_reached_b: "That's a waypoint. We're right on schedule.",

  missed_turn: "Ha ha ha ha! You missed it! Oh, that's beautiful. Okay, okay, we go around.",
  missed_turn_b: "Ha! Ha ha ha! Kid, the turn was right there! I'm cryin' over here.",
  missed_turn_c: "Heh heh heh. You know what? I'm not even mad. That was funny. Turn around.",
  missed_turn_d: "Ha ha ha! Twenty years in this business, I never seen nothin' like that.",
  reroute: "Alright, enough laughin'. Follow the teal line back to the route.",
  reroute_b: "Bada bing, bada boom. Teal line. Get back on it.",
  back_on_route: "There he is. Back in business.",

  gps_lost: "Lost the signal for a sec. Keep goin', I'll catch up.",
  arrive_500: "Destination's comin' up in 500 feet.",
  arrive_left: "We're here. It's on your left. Pleasure doin' business.",
  arrive_right: "We're here. On your right. Pleasure doin' business.",
  arrive_b: "You made it. Not bad, kid. Not bad.",
  route_saved: "Route saved. That stays between us.",
  goodbye: "Pufintom's signin' off. Drive safe, capisce?"
};

window.Voice = (() => {
  const LINES = window.PUFINTOM;
  let mode = 'pufintom'; // 'pufintom' | 'plain' | 'off'
  try { mode = localStorage.getItem('er_voice') || 'pufintom'; } catch (e) {}
  let current = null, lastCode = '';
  const variants = base => Object.keys(LINES).filter(k => k === base || new RegExp('^' + base + '_[b-z]$').test(k));

  function pickVoice() {
    const vs = speechSynthesis.getVoices().filter(v => /^en(-|_)US/i.test(v.lang));
    return vs.find(v => /male|daniel|fred|alex|guy|david|mark/i.test(v.name) && !/female/i.test(v.name)) || vs[0] || null;
  }
  function tts(text, character) {
    if (!('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const v = pickVoice(); if (v) u.voice = v;
      if (character) { u.pitch = 0.6; u.rate = 0.92; }
      speechSynthesis.speak(u);
    } catch (e) {}
  }
  function stop() {
    if (current) { try { current.pause(); } catch (e) {} current = null; }
    try { speechSynthesis.cancel(); } catch (e) {}
  }
  /* say('turn_left_now', 'Turn left') — pack line in Pufintom mode, plain text otherwise */
  function say(base, plain) {
    if (mode === 'off') return;
    if (mode === 'plain') { if (plain) tts(plain, false); return; }
    const opts = variants(base);
    if (!opts.length) { if (plain) tts(plain, true); return; }
    let code = opts[Math.floor(Math.random() * opts.length)];
    if (opts.length > 1 && code === lastCode) code = opts[(opts.indexOf(code) + 1) % opts.length];
    lastCode = code;
    stop();
    const a = new Audio(`audio/pufintom/${code}.mp3`);
    current = a;
    a.addEventListener('error', () => { if (current === a) { current = null; tts(LINES[code], true); } }, { once: true });
    a.play().catch(() => { if (current === a) { current = null; tts(LINES[code], true); } });
  }
  function setMode(m) { mode = m; try { localStorage.setItem('er_voice', m); } catch (e) {} if (m === 'off') stop(); }
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => {};
  return { say, stop, setMode, get mode() { return mode; } };
})();
