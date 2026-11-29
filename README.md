# RISA Chicken – Simple Mobile + Receipt Photo OCR

A small mobile-first application built with plain **HTML, CSS and vanilla JavaScript**. No framework and no paid OCR service are used.

## Start the app

1. Extract the ZIP file.
2. For a computer test, open a terminal in this folder and run:

   ```bash
   python3 -m http.server 8080
   ```

3. Open `http://localhost:8080`.
4. On iPhone, host the folder on an **HTTPS** website, then open that HTTPS address in Safari. iPhone camera access requires a secure context; opening the app from an arbitrary HTTP address may block the camera.

## Take or upload a receipt photo

1. Open the **ورقة CHAMS** tab.
2. Press **تصوير بالكاميرا** to open the phone camera, or **اختيار صورة** to select a photo from the iPhone photo library or Files.
3. The selected image appears in the preview. It is resized to a maximum dimension of 1,800 pixels and saved with the current local receipt data.
4. Press **استخراج البيانات من الصورة**.
5. The app loads Tesseract.js and the German + English language data, then reads text in the browser.
6. Review every proposed row. Pick the correct product, correct the quantity/unit if needed, and tick **أؤكد صحة هذا السطر**.
7. Press **اعتماد السطور المؤكدة**. Only confirmed rows are used, after a confirmation prompt. They replace the current receipt rows; unchecked rows are not imported.

### OCR dependencies and limitations

- OCR uses Tesseract.js 5 through its official jsDelivr browser bundle, with `deu+eng` language data. The OCR library, WebAssembly core/worker and language data are downloaded at runtime. The first OCR run requires an internet connection. Tesseract.js runs recognition in the browser; this app does not send the receipt to a paid OCR API.
- The image itself is processed locally by the browser worker. The compressed preview is stored in this browser's localStorage as part of the receipt data.
- The current parser recognizes likely row lines using quantity/unit patterns, article-code patterns and product-name matching against the saved product list. It is not a specialist invoice table model. It can miss rows or misread digits, especially when a receipt is tilted, blurred, photographed at an angle, or contains marks crossing the text.
- Confidence is shown per extracted OCR line. It is not proof of correctness. A line must be mapped to a product, have a valid quantity and be explicitly checked before it can be accepted.
- Direct PDF OCR is not implemented in this simple build. Use a photo or screenshot of the PDF page.

## Mobile controls

- The camera input is `accept="image/*" capture="environment"`.
- The gallery input is `accept="image/*"`.
- The two controls are displayed at the top of the CHAMS Receipt tab. No separate settings page is needed to find them.

## Simple interface

- **Inventory:** one product card per item. Edit the current stock and minimum directly in the card.
- **CHAMS receipt:** sample lines from the supplied receipt, photo capture/upload, OCR review and manual line review.
- Add or delete a product; search by German name, Arabic name, category, or article number.
- The full 142-item bilingual master catalogue is loaded into the Inventory tab, in source category order.

## Data saving and JSON

- The app automatically saves edits in this browser's `localStorage`.
- `data.json` is the editable starter dataset in the project.
- **Save JSON** downloads the current live data as a portable backup.
- **Restore JSON** loads a previous backup and replaces the current data after confirmation.

Browser security prevents a website from silently overwriting the source `data.json` file inside the ZIP. To update the starter file, export JSON and replace `data.json` manually, or use the JSON backup/restore controls.

## Excel and PDF

- **Excel** creates a real `.xlsx` workbook using the built-in OOXML/ZIP writer in `xlsx.js`. It contains inventory and receipt worksheets. It works offline and does not require SheetJS.
- **PDF** opens the browser print dialog with a report containing the inventory and receipt. Choose **Save as PDF**. On iPhone, use the print preview/share controls.

## Notes

- Product starting stock and minimum values are blank; no stock values have been invented.
- The handwritten receipt note `+ Becher mit Deckel` remains a note and is not invented as a product line.
- The starter receipt image is stored at `assets/chams-receipt.jpg`.


## Product catalogue imported

The full catalogue from `Produktliste_Risa (1).pdf` (dated 28.11.2026) is now bundled: 142 products in 7 categories (12 chicken & meat, 40 sauces & pickles, 9 bread & other, 18 vegetables & dry goods, 33 packaging, 12 equipment & filters, 18 cleaning). German and Arabic product/category names and the source unit are stored for every item. The source has no stock counts, minimum levels, or article codes for the 142 lines, so these remain blank. Existing CHAMS receipt IDs/article codes and stock values are retained where names match. Existing browser data is migrated by merging the master catalogue without resetting saved stock values or receipt history.
