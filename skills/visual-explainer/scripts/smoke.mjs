#!/usr/bin/env node
import {parseSmokeArgs,runSmoke} from './lib/smoke.mjs';
const options=parseSmokeArgs(process.argv.slice(2));
if(!options){console.error('Usage: node scripts/smoke.mjs <file.html> [--screenshots <dir>]');process.exitCode=2;}
else try{const result=await runSmoke(options);console.log(`Smoke passed: ${result.states} states`);}catch(error){console.error(`Smoke failed: ${error.message}`);process.exitCode=1;}
