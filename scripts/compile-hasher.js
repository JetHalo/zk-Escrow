const path = require('path');
const fs = require('fs');

// Use circomlibjs generator to create MiMC sponge hasher bytecode
// (same parameters as the circuit: seed "mimcsponge", 220 rounds)
const genContract = require('../apps/web/node_modules/circomlibjs/src/mimcsponge_gencontract.js');

const outputPath = path.join(__dirname, 'hasher.json');

function main() {
  const contract = {
    contractName: 'Hasher',
    abi: genContract.abi,
    bytecode: genContract.createCode('mimcsponge', 220),
  };

  fs.writeFileSync(outputPath, JSON.stringify(contract, null, 2));
  console.log(`Hasher artifact written to ${outputPath}`);
}

main();
