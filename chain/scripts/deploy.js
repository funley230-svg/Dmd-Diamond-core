// Deploys DMDTestToken to Base Sepolia (testnet) ONLY.
//   DEPLOYER_PRIVATE_KEY=<throwaway test wallet key> npx hardhat run scripts/deploy.js --network baseSepolia
// Use a brand-new wallet that holds only free test ETH. Never use a wallet that holds anything real.
const { ethers, network } = require("hardhat");

async function main() {
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  if (network.name !== "hardhat" && chainId !== 84532) {
    throw new Error(`Refusing to deploy: chain id ${chainId} is not Base Sepolia (84532).`);
  }
  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("No deployer account. Set DEPLOYER_PRIVATE_KEY for this command only.");
  console.log("Network:", network.name, "chain id", chainId);
  console.log("Deployer (also receives the whole test supply):", deployer.address);

  const Factory = await ethers.getContractFactory("DMDTestToken");
  const token = await Factory.deploy(deployer.address);
  await token.waitForDeployment();
  console.log("DMDTestToken deployed at:", await token.getAddress());
  console.log("Copy this address into docs. The key was never printed or saved.");
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });
