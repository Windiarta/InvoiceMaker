import 'dotenv/config';
import { getRPSChoices } from './game.js';
import { capitalize, InstallGlobalCommands } from './utils.js';

// Get the game choices from game.js
function createCommandChoices() {
  const choices = getRPSChoices();
  const commandChoices = [];

  for (let choice of choices) {
    commandChoices.push({
      name: capitalize(choice),
      value: choice.toLowerCase(),
    });
  }

  return commandChoices;
}

// Simple test command
const TEST_COMMAND = {
  name: 'test',
  description: 'Basic command',
  type: 1,
  integration_types: [0, 1],
  contexts: [0, 1, 2],
};

// Command containing options
const CHALLENGE_COMMAND = {
  name: 'challenge',
  description: 'Challenge to a match of rock paper scissors',
  options: [
    {
      type: 3,
      name: 'object',
      description: 'Pick your object',
      required: true,
      choices: createCommandChoices(),
    },
  ],
  type: 1,
  integration_types: [0, 1],
  contexts: [0, 2],
};

// Invoice command (tanpa modal) - gunakan input langsung via opsi
const INVOICE_COMMAND = {
  name: 'invoice',
  description: 'Buat invoice dari daftar barang (format items: nama|jumlah|harga; ...)',
  type: 1,
  integration_types: [0, 1],
  contexts: [0, 1, 2],
  options: [
    {
      type: 3,
      name: 'items',
      description: 'Daftar barang: nama|jumlah|harga; pisahkan dengan ;',
      required: true,
    },
    {
      type: 3,
      name: 'note',
      description: 'Catatan di bawah ringkasan (opsional)',
      required: false,
    },
    {
      type: 3,
      name: 'recipient',
      description: 'Nama penerima (opsional)',
      required: false,
    },
  ],
};

const ALL_COMMANDS = [TEST_COMMAND, CHALLENGE_COMMAND, INVOICE_COMMAND];

InstallGlobalCommands(process.env.APP_ID, ALL_COMMANDS);
