# Base Sepolia test token: how to run and deploy (testnet only)

**Status of the contract: written, not compiled, not run, not audited.** I had no Solidity compiler where I worked, so nothing in `chain/` has been executed. The first run on GitHub Actions is the first real test. Do not describe the token as tested until that run is green.

This is a learning exercise on a **free test network**. Test tokens have no value. Do not sell them, promote them as an investment or ask anyone for money.

## Step 1: let GitHub run the tests for free

1. Put this project in your GitHub repository (the `.github/workflows/contracts.yml` file is already included).
2. Open the **Actions** tab. The `tests` workflow runs on each push.
3. If `contracts` is green, the contract compiled and its 8 tests passed. If it is red, open the log and send it to me; fixing it is the next job.

## Step 2: deploy to Base Sepolia (only after Step 1 is green, and with an adult's agreement)

1. Make a **brand-new** wallet used for nothing else. Its key will only ever hold free test ETH.
2. Get free Base Sepolia test ETH from an official faucet. I have not verified any faucet link, so look one up on Base's official documentation.
3. On your own computer or Termux, in the `chain` folder: `npm install`, then
   ```
   DEPLOYER_PRIVATE_KEY=<the throwaway key> npx hardhat run scripts/deploy.js --network baseSepolia
   ```
   The script refuses to run on any network other than Base Sepolia (chain id 84532).
4. **Never** paste that key into a chat (including with me), a file in the repository or a screenshot. I will not ask for it.

## What the token is

Name "DMD Test Token", symbol `tDMD`, 18 decimals, a fixed supply of 100,000,000 minted once to the deployer. No owner, no mint, no burn, no pause, no fees. Because it lives on Base, it is a **token on another chain**, not an independent blockchain with its own native coin.

## After deployment

Record the contract address and a block-explorer link in `docs/`. Do not invent users, volume, listings or prices.
