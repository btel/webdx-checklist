# Checklist

Simple collaborative checklist with Automerge demonstrating CRUD (create, read, update, delete) operations.

Each participant can modify the list and multiple updates are time throttled to be batched in a single message. Conflicts are hopefully resolved via Automerge.

For CRUD operations without Automerge, see [Corkboard](https://codeberg.org/webxdc/corkboard).

## Demo

[Online-Demo](https://webxdc.codeberg.page/checklist/@master/)


## Building

To create a `.xdc` file that can be attached to a group, execute:

```sh
./create-xdc.sh
```


## Run

To test the app in your browser run:
```
npm install
npm start
```

1. Open [http://127.0.0.1:8080](http://127.0.0.1:8080) in your web browser
2. Click 'Add Peer' to open as many peers as you like
3. Type a message and press 'Send' to see the update in each peer. (For Safari you might need to check the setting under Develop > Disable Local File Restrictions.)

