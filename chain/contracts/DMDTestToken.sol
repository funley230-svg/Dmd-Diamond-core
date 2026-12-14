// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title DMD Test Token (educational, TESTNET ONLY)
/// @notice A fixed-supply ERC-20 for learning on Base Sepolia. It has no value.
/// @dev Deliberately minimal. There is no owner, no minting after deployment, no burning,
///      no pausing, no fees, no blacklist and no upgrade path. The whole supply is minted
///      once, in the constructor, to the address chosen at deployment.
///
///      STATUS: compiled and 8 Hardhat tests passing on GitHub Actions run 49237948648. NOT audited, NOT deployed.
///      Run `npx hardhat test` (see chain/README) before relying on it. It has not been audited.
contract DMDTestToken is ERC20 {
    /// @notice Fixed supply: 100,000,000 tokens with 18 decimals.
    uint256 public constant MAX_SUPPLY = 100_000_000 * 10 ** 18;

    error ZeroAddressHolder();

    constructor(address initialHolder) ERC20("DMD Test Token", "tDMD") {
        if (initialHolder == address(0)) revert ZeroAddressHolder();
        _mint(initialHolder, MAX_SUPPLY);
    }
}
