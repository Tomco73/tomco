name: Update rates (every 30s)

on:
  schedule:
    - cron: '* * * * *'
  workflow_dispatch:

permissions:
  contents: write

jobs:
  update:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - name: Update rates.json (2 runs, 30s apart)
        run: |
          node update-rates.mjs
          sleep 30
          node update-rates.mjs
      - name: Commit if changed
        run: |
          git config user.name "tomco-rates-bot"
          git config user.email "tomco-rates-bot@users.noreply.github.com"
          git add rates.json
          git diff --cached --quiet || git commit -m "chore: update rates.json"
          git push
