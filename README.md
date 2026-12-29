# relay-login

Publishes `ice.json`: a relay login that expires in two days, for a browser game whose players cannot
always link directly. A job renews it twice a day. The file is meant to be public; the API token that
makes the logins is an Actions secret and is in no file.

The `usage` job fails on purpose when over 70 % of the month's relay traffic is used.

GitHub stops the schedule of a public repository after 60 days without a commit and sends an e-mail
first: press "Enable workflow" on the Actions page, or commit anything.
