# Checklist

Simple collaborative checklist with Automerge demonstrating CRUD (create, read, update, delete) operations.

Each participant can modify the list and conflicts are hopefully resolved via Automerge.

For CRUD operations without Automerge, see [Corkboard](https://codeberg.org/webxdc/corkboard).

## Demo

[Online-Demo](https://webxdc.codeberg.page/checklist/@pages/)

## Developing

### Installing Dependencies

After cloning this repo, install dependencies:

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

### Releasing

1. Follow [Building](#building)
2. Go to <https://codeberg.org/webxdc/checklist/releases/new>
3. Upload the `.xdc` file from `dist-xdc/`. Make sure that the name of the file is the same as in the previous releases.<!-- This is so that the latest release download link always works, and never starts pointing to a non-existent file.-->
4. Fill and submit the form.
