require("@nomicfoundation/hardhat-toolbox");

// The private key is read ONLY from an environment variable on your own device.
// Never write a key into this file, a commit, a chat or a screenshot.
const key = process.env.DEPLOYER_PRIVATE_KEY;

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: { version: "0.8.24", settings: { optimizer: { enabled: true, runs: 200 } } },
  networks: {
    // The only public network this project is set up for: Base Sepolia (a free test network).
    baseSepolia: {
      url: process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org",
      chainId: 84532,
      accounts: key ? [key] : [],
    },
  },
};
