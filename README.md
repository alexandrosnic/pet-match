# Pet Match

A swipe-style pet adoption prototype. People browse pets one card at a time and like or pass. Pets are listed by private individuals or by shelters.

## Run

Needs Node 22.13 or newer. There are no dependencies to install.

```
npm start
```

Open http://localhost:3000. Set `PORT` to use another port.

The database is the file `data.db`, created on first run with eight sample pets. Delete it to start over.

## Demo accounts

Both use the password `demo1234`.

| Email | Type |
|---|---|
| shelter@example.com | Shelter with five listings |
| maria@example.com | Person with three listings |

Sign up with a new account to swipe through all eight sample pets.

## What it does

- Sign up as a person or a shelter. Either kind of account can both adopt and list.
- Find a pet: drag the card right to like or left to pass, or use the buttons. Filter by dogs, cats or other.
- My likes: the pets you liked, with the lister's email.
- My listings: add a pet with an optional photo, see who liked each pet, and mark a pet as adopted.

## Prototype limits

- Liking a pet shares your name and email with the lister straight away. There is no in-app chat and no approval step.
- Shelters are not verified, and listings are not moderated.
- There is no location search. City is shown on the card only.
- Photos are stored inside the database, and the session cookie is not marked `Secure`. Both need changing before this goes on the public internet.

## Licence

MIT. See [LICENSE](LICENSE).
