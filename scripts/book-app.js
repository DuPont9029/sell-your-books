// Variabili globali per filtri
let currentSearchTerm = '';
let allBooks = [];

// Inizializzazione dell'app
document.addEventListener('DOMContentLoaded', async () => {
    try {
        showMessage('Inizializzazione in corso...', 'info');
        await bookManager.initialize();
        await loadBooks();
        hideMessage();
    } catch (error) {
        showError('Errore nell\'inizializzazione: ' + error.message);
    }
});

// Carica tutti i libri
async function loadBooks() {
    try {
        allBooks = await bookManager.getAllBooks();
        await updateStats();
        filterAndDisplayBooks();
    } catch (error) {
        showError('Errore nel caricamento dei libri: ' + error.message);
    }
}

// Alias per compatibilità con funzione.js
async function displayBooks() {
    await loadBooks();
}

// Filtra e mostra i libri
function filterAndDisplayBooks() {
    let filteredBooks = [...allBooks];
    
    // Applica filtro di ricerca
    if (currentSearchTerm) {
        filteredBooks = filteredBooks.filter(book => 
            book.nome.toLowerCase().includes(currentSearchTerm.toLowerCase()) ||
            book.isbn.toLowerCase().includes(currentSearchTerm.toLowerCase()) ||
            book.autori.toLowerCase().includes(currentSearchTerm.toLowerCase())
        );
    }
    
    displayBooksGrid(filteredBooks);
}

// Mostra i libri nella griglia
function displayBooksGrid(books) {
    const grid = document.getElementById('book-grid');
    
    if (books.length === 0) {
        grid.innerHTML = `
            <div style="grid-column: 1 / -1; text-align: center; padding: 3rem; color: #64748b;">
                <i class="fas fa-book" style="font-size: 3rem; margin-bottom: 1rem; opacity: 0.5;"></i>
                <h3>Nessun libro trovato</h3>
                <p>Aggiungi il tuo primo libro scansionando un ISBN o inserendolo manualmente</p>
            </div>
        `;
        return;
    }
    
    grid.innerHTML = books.map(book => {
        const safeIsbn = book.isbn.replace(/'/g, "\\'");
        const safeName = escapeHtml(book.nome);
        const safeAuthors = escapeHtml(book.autori || 'Autore sconosciuto');
        const price = book.prezzo_vendita ? `€${book.prezzo_vendita.toFixed(2)}` : 'Prezzo non disponibile';
        
        // URL copertina - usa sempre Libraccio come fonte principale
        const coverUrl = book.cover_url || `https://www.libraccio.it/images/${book.isbn}_0_350_0_75.jpg`;
        
        return `
        <div class="book-card">
            <div class="book-cover">
                <img src="${coverUrl}" 
                     alt="Copertina di ${safeName}" 
                     onerror="this.src='https://via.placeholder.com/120x180/e2e8f0/64748b?text=Nessuna+Copertina'"
                     style="width: 100%; height: 180px; object-fit: cover; border-radius: 8px;">
            </div>
            <div class="book-copies-badge">${book.numero} ${book.numero === 1 ? 'copia' : 'copie'}</div>
            <div class="book-title">${safeName}</div>
            <div class="book-authors">
                <i class="fas fa-user"></i> ${safeAuthors}
            </div>
            <div class="book-isbn">
                <i class="fas fa-barcode"></i> ISBN: ${book.isbn}
            </div>
            <div class="book-price">
                <i class="fas fa-euro-sign"></i> ${price}
            </div>
            <div class="book-date">
                <i class="fas fa-clock"></i>
                Aggiornato: ${formatDate(book.last_updated)}
            </div>
            <div class="book-actions">
                <button class="btn-modern btn-primary-modern" onclick="editBook(${book.id})">
                    <i class="fas fa-edit"></i> Modifica
                </button>
                <button class="btn-modern btn-warning-modern" onclick="updateCopies('${safeIsbn}', ${book.numero})">
                    <i class="fas fa-plus"></i> Aggiungi Copia
                </button>
                <button class="btn-modern btn-danger-modern" onclick="deleteBookConfirm('${safeIsbn}', '${safeName}')">
                    <i class="fas fa-trash"></i> Elimina
                </button>
            </div>
        </div>
        `;
    }).join('');
}

// Aggiorna le statistiche
async function updateStats() {
    try {
        const stats = await bookManager.getStats();
        document.getElementById('stat-total').textContent = stats.total || 0;
        document.getElementById('stat-copies').textContent = stats.total_copies || 0;
        document.getElementById('stat-avg-price').textContent = stats.avg_price ? `€${stats.avg_price.toFixed(2)}` : '€0.00';
        document.getElementById('stat-read').textContent = stats.absolute_price ? `€${stats.absolute_price.toFixed(2)}` : '€0.00';
        document.getElementById('stat-unread').textContent = stats.real_price ? `€${stats.real_price.toFixed(2)}` : '€0.00';
        document.getElementById('total-count').textContent = stats.total || 0;
    } catch (error) {
        console.error('Errore nell\'aggiornamento delle statistiche:', error);
    }
}

// Cerca libri
function searchBooks() {
    currentSearchTerm = document.getElementById('search-input').value.trim();
    filterAndDisplayBooks();
}

// Event listener per ricerca in tempo reale
document.getElementById('search-input').addEventListener('input', (e) => {
    currentSearchTerm = e.target.value.trim();
    filterAndDisplayBooks();
});

// Modifica libro
function editBook(id) {
    const book = allBooks.find(b => b.id === id);
    if (!book) return;
    
    document.getElementById('modalTitle').textContent = 'Modifica Libro';
    document.getElementById('book-id').value = book.id;
    document.getElementById('book-name').value = book.nome;
    document.getElementById('book-isbn').value = book.isbn;
    document.getElementById('book-copies').value = book.numero;
    document.getElementById('book-price').value = book.prezzo_vendita || 0;
    document.getElementById('book-authors').value = book.autori || '';
    
    new bootstrap.Modal(document.getElementById('bookModal')).show();
}

// Salva libro (aggiungi o modifica)
async function saveBook() {
    const id = document.getElementById('book-id').value;
    const nome = document.getElementById('book-name').value.trim();
    const isbn = document.getElementById('book-isbn').value.trim();
    const numero = parseInt(document.getElementById('book-copies').value) || 1;
    const prezzo_vendita = parseFloat(document.getElementById('book-price').value) || 0.0;
    const autori = document.getElementById('book-authors').value.trim();
    
    if (!nome || !isbn) {
        showError('Nome e ISBN sono obbligatori');
        return;
    }
    
    // Valida ISBN (controllo semplice per lunghezza)
    if (isbn.length !== 10 && isbn.length !== 13) {
        showError('ISBN deve essere di 10 o 13 cifre');
        return;
    }
    
    if (!/^\d+$/.test(isbn)) {
        showError('ISBN deve contenere solo numeri');
        return;
    }
    
    try {
        if (id) {
            // Modifica
            await bookManager.updateBook(parseInt(id), nome, isbn, numero, prezzo_vendita, autori);
            showMessage('Libro aggiornato con successo!');
        } else {
            // Aggiungi
            const coverUrl = window.currentBookCoverUrl || '';
            await bookManager.addBook(nome, isbn, prezzo_vendita, autori, coverUrl);
            showMessage('Libro aggiunto con successo!');
        }
        
        // Chiudi modal e ricarica
        bootstrap.Modal.getInstance(document.getElementById('bookModal')).hide();
        await loadBooks();
        
    } catch (error) {
        showError('Errore nel salvataggio: ' + error.message);
    }
}

// Mostra modal per aggiungere libro
function showAddModal() {
    document.getElementById('modalTitle').textContent = 'Aggiungi Libro';
    document.getElementById('book-form').reset();
    document.getElementById('book-id').value = '';
    document.getElementById('book-copies').value = '1';
    document.getElementById('book-price').value = '0.00';
    new bootstrap.Modal(document.getElementById('bookModal')).show();
}

// Aggiorna numero copie
async function updateCopies(isbn, currentCopies) {
    try {
        await bookManager.updateBookCopies(isbn, currentCopies + 1);
        await loadBooks();
        showMessage('Numero copie aggiornato con successo!');
    } catch (error) {
        showError('Errore nell\'aggiornamento: ' + error.message);
    }
}

// Conferma eliminazione
function deleteBookConfirm(isbn, nome) {
    if (confirm(`Sei sicuro di voler eliminare "${nome}"?`)) {
        deleteBook(isbn);
    }
}

// Elimina libro
async function deleteBook(isbn) {
    try {
        await bookManager.deleteBook(isbn);
        await loadBooks();
        showMessage('Libro eliminato con successo!');
    } catch (error) {
        showError('Errore nell\'eliminazione: ' + error.message);
    }
}

// Salva su S3
async function saveToS3() {
    try {
        showMessage('Salvataggio su S3 in corso...', 'info');
        await bookManager.saveToS3();
        showMessage('Dati salvati su S3 con successo!');
    } catch (error) {
        showError('Errore nel salvataggio su S3: ' + error.message);
    }
}

// Scansione ISBN
async function startISBNScan() {
    const isbn = prompt('Inserisci l\'ISBN del libro (scansiona o digita):');
    if (isbn) {
        try {
            showMessage('Processando ISBN...', 'info');
            const result = await processBarcodeScanning(isbn);
            
            if (result.success) {
                await loadBooks();
                hideMessage();
            }
        } catch (error) {
            showError('Errore nella scansione ISBN: ' + error.message);
        }
    }
}

// Utility functions
function showMessage(message, type = 'success') {
    const alert = document.getElementById('message-alert');
    const text = document.getElementById('message-text');
    
    text.textContent = message;
    alert.className = `alert-modern alert-${type === 'info' ? 'primary' : 'success'}-modern`;
    alert.style.display = 'block';
    
    if (type !== 'info') {
        setTimeout(() => {
            alert.style.display = 'none';
        }, 3000);
    }
}

function showError(message) {
    const alert = document.getElementById('error-alert');
    const text = document.getElementById('error-text');
    
    text.textContent = message;
    alert.style.display = 'block';
    
    setTimeout(() => {
        alert.style.display = 'none';
    }, 5000);
}

function hideMessage() {
    document.getElementById('message-alert').style.display = 'none';
    document.getElementById('error-alert').style.display = 'none';
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function formatDate(dateString) {
    const date = new Date(dateString);
    return date.toLocaleDateString('it-IT', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

// Funzione per mostrare notifiche (implementazione per funzione.js)
function showNotification(message, type = 'info') {
    if (type === 'success') {
        showMessage(message, 'success');
    } else if (type === 'error') {
        showError(message);
    } else {
        showMessage(message, 'info');
    }
}

// Aggiungi pulsanti per operazioni avanzate
document.addEventListener('DOMContentLoaded', () => {
    // Aggiungi pulsante salva S3 nell'header
    const header = document.querySelector('.header');
    if (header) {
        const saveBtn = document.createElement('button');
        saveBtn.className = 'logout-btn';
        saveBtn.style.right = '120px';
        saveBtn.innerHTML = '<i class="fas fa-cloud-upload-alt"></i> Salva S3';
        saveBtn.onclick = saveToS3;
        header.appendChild(saveBtn);
        
        // Pulsante per scansione ISBN
        const scanBtn = document.createElement('button');
        scanBtn.className = 'logout-btn';
        scanBtn.style.right = '240px';
        scanBtn.innerHTML = '<i class="fas fa-barcode"></i> Scansiona ISBN';
        scanBtn.onclick = startISBNScan;
        header.appendChild(scanBtn);
    }
});

// Funzione per cercare libro tramite ISBN usando funzione.js
async function searchBookByISBN() {
    const isbnInput = document.getElementById('book-isbn');
    const loadingDiv = document.getElementById('isbn-loading');
    const searchBtn = document.getElementById('search-isbn-btn');
    
    const isbn = isbnInput.value.trim();
    if (!isbn) {
        showError('Inserisci un ISBN valido');
        return;
    }
    
    // Mostra loading
    loadingDiv.style.display = 'block';
    searchBtn.disabled = true;
    
    try {
        // Chiama la funzione da funzione.js
        const bookData = await window.cercaLibroLibraccio(isbn);
        
        if (bookData && !bookData.error) {
            // Auto-compila i campi del form
            if (bookData.title && bookData.title !== 'Titolo non trovato') {
                document.getElementById('book-name').value = bookData.title;
            }
            
            if (bookData.authors && bookData.authors !== 'Autore non trovato') {
                document.getElementById('book-authors').value = bookData.authors;
            }
            
            if (bookData.price && bookData.price !== 'Prezzo non disponibile') {
                // Estrai il prezzo numerico dalla stringa
                const priceMatch = bookData.price.match(/[\d,]+/);
                if (priceMatch) {
                    const price = priceMatch[0].replace(',', '.');
                    document.getElementById('book-price').value = price;
                }
            }
            
            // Genera l'URL della copertina Libraccio usando l'ISBN
            window.currentBookCoverUrl = `https://www.libraccio.it/images/${isbn}_0_350_0_75.jpg`;
            
            showMessage('✅ Informazioni libro trovate e compilate automaticamente!');
        } else {
            showError('❌ Libro non trovato su Libraccio. Compila manualmente i campi.');
            // Anche se il libro non è trovato, genera comunque l'URL della copertina Libraccio
            window.currentBookCoverUrl = `https://www.libraccio.it/images/${isbn}_0_350_0_75.jpg`;
        }
        
    } catch (error) {
        console.error('Errore nella ricerca ISBN:', error);
        showError('❌ Errore durante la ricerca. Riprova o compila manualmente.');
        // Anche in caso di errore, genera l'URL della copertina Libraccio
        window.currentBookCoverUrl = `https://www.libraccio.it/images/${isbn}_0_350_0_75.jpg`;
    } finally {
        // Nascondi loading
        loadingDiv.style.display = 'none';
        searchBtn.disabled = false;
    }
}

// Variabile globale per il controllo dello scanner
let isScanning = false;
let codeReader = null;

// Funzione per avviare la scansione ISBN
async function startISBNScan() {
    const scannerContainer = document.getElementById('scanner-container');
    const scannerDiv = document.getElementById('scanner');
    const scanBtn = document.getElementById('scan-isbn-btn');
    
    if (isScanning) {
        return;
    }
    
    try {
        // Mostra l'interfaccia scanner
        scannerContainer.style.display = 'block';
        scanBtn.disabled = true;
        isScanning = true;
        
        // Inizializza ZXing CodeReader
        codeReader = new ZXing.BrowserMultiFormatReader();
        
        console.log("Scanner ZXing inizializzato");
        
        // Nascondi overlay
        const overlay = scannerDiv.querySelector('.scanner-overlay');
        if (overlay) {
            overlay.style.display = 'none';
        }
        
        // Crea manualmente l'elemento video
        const videoElement = document.createElement('video');
        videoElement.style.width = '100%';
        videoElement.style.height = '100%';
        videoElement.style.objectFit = 'cover';
        videoElement.autoplay = true;
        videoElement.muted = true;
        videoElement.playsInline = true;
        
        // Pulisci il contenitore e aggiungi il video
        scannerDiv.innerHTML = '';
        scannerDiv.appendChild(videoElement);
        
        // Avvia la scansione con l'elemento video creato manualmente
        const result = await codeReader.decodeOnceFromVideoDevice(undefined, videoElement);
        
        if (result) {
            const code = result.getText();
            console.log('Codice rilevato:', code);
            
            // Verifica che sia un ISBN valido (10 o 13 cifre)
            if (code && (code.length === 10 || code.length === 13) && /^\d+$/.test(code)) {
                // Inserisci l'ISBN nel campo
                document.getElementById('book-isbn').value = code;
                
                showMessage(`📱 ISBN scansionato: ${code}`);
                
                // Ferma lo scanner
                stopISBNScan();
                
                // Avvia automaticamente la ricerca
                setTimeout(() => {
                    searchBookByISBN();
                }, 500);
            } else {
                showError('❌ Codice non valido. Riprova con un ISBN.');
                stopISBNScan();
            }
        }
        
    } catch (error) {
        console.error('Errore inizializzazione scanner:', error);
        showError('❌ Errore nell\'accesso alla camera. Verifica i permessi del browser.');
        stopISBNScan();
    }
}

// Funzione per fermare la scansione
function stopISBNScan() {
    if (isScanning && codeReader) {
        try {
            codeReader.reset();
        } catch (error) {
            console.error('Errore stop scanner:', error);
        }
        
        codeReader = null;
        isScanning = false;
        
        const scannerContainer = document.getElementById('scanner-container');
        const scanBtn = document.getElementById('scan-isbn-btn');
        
        scannerContainer.style.display = 'none';
        scanBtn.disabled = false;
        
        // Ripristina il contenuto originale del scanner
        const scannerDiv = document.getElementById('scanner');
        scannerDiv.innerHTML = `
            <div class="scanner-overlay" style="position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); color: white; text-align: center; z-index: 10;">
                <i class="fas fa-camera fa-2x mb-2"></i>
                <div>Inquadra il codice a barre</div>
                <small>Posiziona il codice al centro</small>
            </div>
        `;
        
        // Pulisci eventuali stream video rimasti
        const videoElements = document.querySelectorAll('video');
        videoElements.forEach(video => {
            if (video.srcObject) {
                const tracks = video.srcObject.getTracks();
                tracks.forEach(track => track.stop());
            }
        });
    }
}