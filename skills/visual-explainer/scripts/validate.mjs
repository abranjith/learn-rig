#!/usr/bin/env node
import {runStageCli} from './lib/stage-cli.mjs';
process.exitCode=await runStageCli('validate',process.argv.slice(2));
