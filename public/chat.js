// Macht aus einer Log-Zeile eine Chat-Zeile, oder null, wenn sie nicht in den Chat gehört.
const LINE = /^\[([\d:]+)\] \[[^\]]*\]: (?:System chat: |\[Not Secure\] )?(.*)$/;
const DEATH = /^(\w{1,16}) ((?:was|drowned|died|blew up|hit the ground|experienced kinetic|froze|discovered the floor|went up|went off|walked into|suffocated|tried to swim|burned|fell|didn't want to live|left the confines|starved|withered|showed) ?.*)$/;

export function chatEvent(line) {
  const [, time, message] = line.match(LINE) ?? [];
  if (!time) return null;
  let m;
  if ((m = message.match(/^<(\w{1,16})> (.*)$/))) return { time, kind: 'say', name: m[1], text: m[2] };
  if ((m = message.match(/^\[(?:Rcon|Server)\] (.*)$/))) return { time, kind: 'server', name: 'Server', text: m[1] };
  if ((m = message.match(/^(\w{1,16}) (joined|left) the game$/))) return { time, kind: m[2], name: m[1], text: m[2] === 'joined' ? 'ist da' : 'ist gegangen' };
  if ((m = message.match(/^(\w{1,16}) has (?:made the advancement|completed the challenge|reached the goal) \[(.+)\]$/))) return { time, kind: 'advancement', name: m[1], text: `hat einen Erfolg: ${m[2]}` };
  if ((m = message.match(DEATH))) return { time, kind: 'death', name: m[1], text: m[2] };
  return null;
}
