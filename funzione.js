// Funzione per cercare libri su Libraccio tramite ISBN (senza proxy)
window.cercaLibroLibraccio = async function(isbn) {
    if (!isbn) {
        console.log('📖 Uso: cercaLibroLibraccio("9788804668237")');
        return;
    }

    try {
        console.log(`🔍 Cercando libro su Libraccio con ISBN: ${isbn}`);

        // URL di Libraccio con ISBN
        const libraccioUrl = `https://www.libraccio.it/src/?FT=${isbn}&ch=libraccio`;

        // Fetch diretto (senza proxy)
        const response = await fetch(libraccioUrl, { mode: 'cors' });

        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

        // Prendiamo il contenuto come testo HTML
        const htmlContent = await response.text();

        // Parsing HTML
        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlContent, 'text/html');

        // Estrazione informazioni
        const titleElement = doc.querySelector('.book-title a, .book-title');
        const priceElement = doc.querySelector('span.currentprice');
        const authorElements = doc.querySelectorAll('span.lAuthor');
        const coverElement = doc.querySelector('.cover img');

        const result = {
            isbn: isbn,
            title: titleElement ? titleElement.textContent.trim() : 'Titolo non trovato',
            price: priceElement ? priceElement.textContent.trim() : 'Prezzo non disponibile',
            authors: authorElements.length ? Array.from(authorElements).map(el => el.textContent.trim()).join(', ') : 'Autore non trovato',
            cover: coverElement ? coverElement.src : 'Immagine non disponibile',
            source: 'Libraccio',
            url: libraccioUrl
        };

        console.log('✅ Risultato trovato:', result);
        return result;

    } catch (error) {
        console.error('❌ Errore nella ricerca su Libraccio:', error);
        return {
            isbn: isbn,
            error: error.message,
            source: 'Libraccio'
        };
    }
};

// Test della funzione
console.log('📚 Libraccio API caricata! Usa: cercaLibroLibraccio("9788804668237")');
