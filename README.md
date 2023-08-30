# Checklist

Simple collaborative checklist with Automerge demonstrating CRUD (create, read, update, delete) operations.

Each participant can modify the list and multiple updates are time throttled to be batched in a single message. Conflicts are hopefully resolved via Automerge.

For CRUD operations without Automerge, see [Corkboard](https://codeberg.org/webxdc/corkboard).

## Demo

[Online-Demo](https://webxdc.codeberg.page/checklist/@pages/)

## Developing

### Installing Dependencies

After cloning this repo, install dependecies:

```
npm install
```

### Testing the app in the browser

To test your work in your browser (with hot reloading!) while developing:

```
npm run dev-mini
# Alternatively to test in a more advanced WebXDC emulator:
npm run dev
```

### Building

To package the WebXDC file:

```
npm run build
```

To package the WebXDC with developer tools inside to debug in Delta Chat, set the `NODE_ENV`
environment variable to "debug":

```
NODE_ENV=debug npm run build
```

The resulting optimized `.xdc` file is saved in `dist-xdc/` folder.
