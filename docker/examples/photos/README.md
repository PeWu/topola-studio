# Standalone Zipped Family Tree Container with Photos

This example uses a multi-stage Docker build to automatically package your `.ged` file and `photos/` folder into a `.gdz` (GEDZIP) archive on-the-fly, preserving your image directory path structure.

## Structure

- Place your `family.ged` file in this directory.
- Place your photos inside a `photos/` folder in this directory, matching the file paths referenced in your GEDCOM (e.g., `photos/person.jpg`).

## Instructions

1. Build your custom container:
   ```bash
   docker build -t my-photo-tree .
   ```
2. Run your container:
   ```bash
   docker run -d -p 8080:8080 my-photo-tree
   ```
3. Open `http://localhost:8080` in your browser.
