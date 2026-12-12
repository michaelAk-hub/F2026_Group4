// The commands the presenter types during the demo (Member 5, week 9).
// Pure functions: text in, action out, so they are easy to test.
//
//   park 4     a car arrives at Spot 04     (sensor sends "occupied")
//   leave 4    the car leaves Spot 04       (sensor sends "free")
//   offline 2  the sensor of Spot 02 stops  (spot becomes Unknown, RQ28)
//   online 2   the sensor comes back
//   status     show every spot
//   help       show the commands
//   quit       stop everything

const HELP = [
  'Commands:',
  '  park <n>     a car arrives at spot n (sensor: occupied)',
  '  leave <n>    the car leaves spot n (sensor: free)',
  '  offline <n>  the sensor of spot n stops (spot shows Unknown)',
  '  online <n>   the sensor of spot n comes back',
  '  status       show all spots',
  '  help         show this list',
  '  quit         stop the demo',
].join('\n');

// the sensor message each command sends
const SENSOR_COMMANDS = { park: 'occupied', leave: 'free', offline: 'offline', online: 'online' };

// "park 4" -> { action: 'sensor', value: 'occupied', spot: 4 }
// spotCount: how many spots exist, so "park 9" with 5 spots is refused with a clear message
function parseCommand(line, spotCount) {
  const words = String(line).trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return { action: 'none' };
  const [name, arg, extra] = words;

  if (['status', 'help', 'quit', 'exit'].includes(name)) {
    if (arg !== undefined) return { action: 'error', message: `"${name}" needs no number.` };
    return { action: name === 'exit' ? 'quit' : name };
  }
  if (!Object.prototype.hasOwnProperty.call(SENSOR_COMMANDS, name)) {
    return { action: 'error', message: `Unknown command "${name}". Type help to see the commands.` };
  }
  if (arg === undefined || extra !== undefined || !/^\d{1,3}$/.test(arg)) {
    return { action: 'error', message: `Write the spot number after "${name}", for example: ${name} 4` };
  }
  const spot = Number(arg);
  if (spot < 1 || spot > spotCount) {
    return { action: 'error', message: `There is no spot ${arg}. The spots are 1 to ${spotCount}.` };
  }
  return { action: 'sensor', value: SENSOR_COMMANDS[name], spot };
}

// One line per spot for the "status" command, from GET /api/spots
function statusLines(spots) {
  return spots.map((s) => `  ${s.location.padEnd(18)} ${s.status}`).join('\n');
}

module.exports = { parseCommand, statusLines, HELP, SENSOR_COMMANDS };
