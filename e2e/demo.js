// Demo launcher (Member 5, week 9): ONE command starts the whole Smart Parking system for the
// demo and the rehearsals, on any computer with Node.js. No MongoDB, Mosquitto or .env is needed.
//
//   cd backend && npm install
//   cd ../e2e && npm install
//   npm run demo
//
// It starts the same real system as the end-to-end tests (support/stack.js): a fresh database,
// an MQTT broker, the real backend on port 3000, the team's seed scripts (administrator and
// 10 spots), and the frontend on http://localhost:5500. It also creates a demo driver account.
// Then the presenter types commands (see support/demo-commands.js) to "move cars": every command
// sends the same MQTT message as a real sensor, so the maps change live, violations are created, etc.
// Everything is deleted when the demo stops (quit or Ctrl+C).
const readline = require('readline');
const { startStack } = require('./support/stack');
const { parseCommand, statusLines, HELP } = require('./support/demo-commands');

const WEB_PORT = Number(process.env.DEMO_WEB_PORT) || 5500;
const SPOTS = 10;
const DRIVER = { name: 'Demo Driver', email: 'demo.driver@parking.test', password: 'DemoDriver2026', carNumber: 'DEM 123' };

async function startDemo({ webPort = WEB_PORT } = {}) {
  const stack = await startStack({ webPort, spots: SPOTS });
  const registered = await stack.api('POST', '/auth/register', { body: DRIVER });
  if (registered.status !== 201) {
    await stack.stop();
    throw new Error(`Could not create the demo driver: ${JSON.stringify(registered.data)}`);
  }

  // runs one command line and gives back the text to show
  async function run(line) {
    const command = parseCommand(line, stack.spots.length);
    if (command.action === 'none') return '';
    if (command.action === 'error') return command.message;
    if (command.action === 'help') return HELP;
    if (command.action === 'quit') return 'quit';
    if (command.action === 'status') {
      const { token } = (await stack.api('POST', '/auth/login', { body: stack.ADMIN })).data;
      const spots = await stack.api('GET', '/spots', { token });
      return statusLines(spots.data.spots);
    }
    const spot = stack.spots[command.spot - 1];
    await stack.sensor(spot.id, command.value);
    return `${spot.location}: sensor sent "${command.value}"`;
  }

  return { stack, run, driver: DRIVER, admin: stack.ADMIN, url: `${stack.webUrl}/login.html` };
}

function welcome(demo) {
  return [
    '',
    'Smart Parking demo is running.',
    `  Open:           ${demo.url}`,
    `  Driver login:   ${demo.driver.email} / ${demo.driver.password}`,
    `  Admin login:    ${demo.admin.email} / ${demo.admin.password}`,
    `  Parking spots:  ${demo.stack.spots.length} (Lot A - Spot 01 to Spot ${String(demo.stack.spots.length).padStart(2, '0')}), all free`,
    '  Test cards:     4242 4242 4242 4242 is accepted, 4000 0000 0000 0002 is declined',
    '',
    HELP,
    '',
  ].join('\n');
}

async function main() {
  console.log('Starting the demo (database, MQTT broker, backend, frontend)...');
  const demo = await startDemo();
  console.log(welcome(demo));

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'demo> ' });
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    rl.close();
    console.log('Stopping the demo, all demo data is deleted...');
    await demo.stack.stop();
    process.exit(0);
  };

  // the commands run one after the other, never at the same time
  let queue = Promise.resolve();
  const handle = async (line) => {
    if (stopping) return;
    try {
      const answer = await demo.run(line);
      if (answer === 'quit') return stop();
      if (answer) console.log(answer);
    } catch (err) {
      console.log(`Something went wrong: ${err.message}`);
    }
    rl.prompt();
  };
  rl.on('line', (line) => { queue = queue.then(() => handle(line)); });
  rl.on('close', () => { queue = queue.then(stop); }); // end of input: finish the commands, then stop
  process.on('SIGINT', stop);
  rl.prompt();
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`The demo could not start: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { startDemo, welcome, DRIVER, SPOTS };
