#!/bin/bash
# Puts the results folder on a branch of its own so it can be looked at afterwards. Usage: ci/save.sh <branch>
set -euo pipefail
mkdir -p results && cd results
echo "commit $GITHUB_SHA, branch $GITHUB_REF_NAME, run $GITHUB_RUN_NUMBER" > run.txt
git init -q -b "$1"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -A && git commit -qm "Results of run $GITHUB_RUN_NUMBER ($GITHUB_SHA)"
git push -f "https://x-access-token:${TOKEN}@github.com/${GITHUB_REPOSITORY}.git" "$1"
