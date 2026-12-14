// Run with: npx hardhat test   (see chain/README.md)
// STATUS: written, not yet run by the author. The first CI run is the first real test.
const { expect } = require("chai");
const { ethers } = require("hardhat");

const SUPPLY = 100_000_000n * 10n ** 18n;

describe("DMDTestToken", function () {
  let token, holder, alice, bob;

  beforeEach(async function () {
    [holder, alice, bob] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("DMDTestToken");
    token = await Factory.deploy(holder.address);
    await token.waitForDeployment();
  });

  it("has the expected name, symbol and decimals", async function () {
    expect(await token.name()).to.equal("DMD Test Token");
    expect(await token.symbol()).to.equal("tDMD");
    expect(await token.decimals()).to.equal(18n);
  });

  it("mints exactly 100,000,000 tokens to the holder and nothing else", async function () {
    expect(await token.MAX_SUPPLY()).to.equal(SUPPLY);
    expect(await token.totalSupply()).to.equal(SUPPLY);
    expect(await token.balanceOf(holder.address)).to.equal(SUPPLY);
    expect(await token.balanceOf(alice.address)).to.equal(0n);
  });

  it("refuses to deploy with the zero address as holder", async function () {
    const Factory = await ethers.getContractFactory("DMDTestToken");
    await expect(Factory.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(Factory, "ZeroAddressHolder");
  });

  it("transfers and conserves supply", async function () {
    await expect(token.transfer(alice.address, 1000n)).to.emit(token, "Transfer").withArgs(holder.address, alice.address, 1000n);
    expect(await token.balanceOf(alice.address)).to.equal(1000n);
    expect(await token.balanceOf(holder.address)).to.equal(SUPPLY - 1000n);
    expect(await token.totalSupply()).to.equal(SUPPLY);
  });

  it("rejects transfers above the balance", async function () {
    await expect(token.connect(alice).transfer(bob.address, 1n)).to.be.revertedWithCustomError(token, "ERC20InsufficientBalance");
    expect(await token.totalSupply()).to.equal(SUPPLY);
  });

  it("rejects transfers to the zero address", async function () {
    await expect(token.transfer(ethers.ZeroAddress, 1n)).to.be.revertedWithCustomError(token, "ERC20InvalidReceiver");
  });

  it("supports approve and transferFrom with exact allowance accounting", async function () {
    await token.approve(alice.address, 500n);
    expect(await token.allowance(holder.address, alice.address)).to.equal(500n);
    await token.connect(alice).transferFrom(holder.address, bob.address, 200n);
    expect(await token.balanceOf(bob.address)).to.equal(200n);
    expect(await token.allowance(holder.address, alice.address)).to.equal(300n);
    await expect(token.connect(alice).transferFrom(holder.address, bob.address, 301n)).to.be.revertedWithCustomError(token, "ERC20InsufficientAllowance");
  });

  it("has no owner, mint, burn, pause, blacklist or fee functions", async function () {
    const names = token.interface.fragments.filter((f) => f.type === "function").map((f) => f.name);
    for (const banned of ["owner", "mint", "burn", "pause", "unpause", "blacklist", "setFee", "transferOwnership", "renounceOwnership", "upgradeTo"]) {
      expect(names, `unexpected function: ${banned}`).to.not.include(banned);
    }
  });
});
