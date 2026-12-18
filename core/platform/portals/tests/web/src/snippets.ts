/** What to paste into a CI so it sends its results here. The token is always read from the CI's own secrets. */

/** One report with curl, from any CI. */
export const curlResults = (address: string): string => `curl --fail-with-body -X POST "${address}/results" \\
  -H "Authorization: Bearer $TESTS_TOKEN" \\
  --url-query "run=$RUN_ID" \\
  --url-query "kind=unit" \\
  --url-query "branch=$BRANCH" \\
  --url-query "commit=$COMMIT" \\
  --url-query "link=$RUN_URL" \\
  --data-binary @junit.xml`;

export const curlCoverage = (address: string): string => `curl --fail-with-body -X POST "${address}/coverage" \\
  -H "Authorization: Bearer $TESTS_TOKEN" \\
  --url-query "run=$RUN_ID" \\
  --url-query "kind=unit" \\
  --url-query "branch=$BRANCH" \\
  --url-query "commit=$COMMIT" \\
  --data-binary @coverage/lcov.info`;

export const checkToken = (address: string): string => `curl --fail-with-body "${address}/check" -H "Authorization: Bearer $TESTS_TOKEN"`;

/** A step of a GitHub Actions job. It cuts big reports into pieces, so one script fits every size. */
export const githubActions = (address: string, chunkBytes: number): string => `- name: Send test results
  if: always()
  continue-on-error: true
  env:
    TESTS_TOKEN: \${{ secrets.TESTS_TOKEN }}
    TESTS_ADDRESS: ${address}
    TESTS_KIND: unit
    BRANCH: \${{ github.head_ref || github.ref_name }}
    RUN_URL: \${{ github.server_url }}/\${{ github.repository }}/actions/runs/\${{ github.run_id }}
  run: |
    send() {
      [ -f "$2" ] || { echo "No $2 to send"; return 0; }
      dir=$(mktemp -d)
      split -b ${chunkBytes} -d -a 3 "$2" "$dir/piece."
      chunks=$(ls "$dir" | wc -l)
      chunk=0
      for piece in "$dir"/piece.*; do
        chunk=$((chunk + 1))
        curl --fail-with-body --retry 3 -X POST "$TESTS_ADDRESS/$1" \\
          -H "Authorization: Bearer $TESTS_TOKEN" \\
          --url-query "run=$GITHUB_RUN_ID" --url-query "kind=$TESTS_KIND" \\
          --url-query "branch=$BRANCH" --url-query "commit=$GITHUB_SHA" \\
          --url-query "author=$GITHUB_ACTOR" --url-query "link=$RUN_URL" \\
          --url-query "chunk=$chunk" --url-query "chunks=$chunks" \\
          --data-binary @"$piece"
      done
    }
    send results junit.xml
    send coverage coverage/lcov.info`;

/** The JSON a CI may send in place of JUnit XML. */
export const JSON_REPORT = JSON.stringify({
  tests: [
    { name: 'adds the tax', suite: 'cart', file: 'src/cart.test.ts', status: 'passed', durationMs: 12 },
    { name: 'empties the cart', suite: 'cart', status: 'failed', durationMs: 40, message: 'expected 0, got 1', details: 'at src/cart.test.ts:21' },
  ],
  metrics: { p95Ms: 320, errorRate: 0.4, requestsPerSecond: 180 },
}, null, 2);

/** Each value the address takes, and what it is for. */
export const PARAMS: ReadonlyArray<[string, string]> = [
  ['run', "The CI's own number of the run. Sending the same run again updates it and never adds a second one."],
  ['kind', 'One of the kinds under Lists: unit, integration, e2e and so on.'],
  ['branch, commit, author', 'What was tested, and by whom.'],
  ['link', "The run's page in your CI."],
  ['environment, name', 'Where it ran, and a title of your own.'],
  ['part', 'For tests split over several jobs: the name of this job. The parts add up to one run.'],
  ['chunk, chunks', 'For a report too big for one request: which piece this is, and how many there are.'],
];
