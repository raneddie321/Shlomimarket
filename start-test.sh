#!/bin/bash
set -e
export PORT=3021 MARKET_SPACE=qa
node --env-file=.env setup.js
node --env-file=.env dev.js
