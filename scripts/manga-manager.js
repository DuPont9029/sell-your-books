class BookManager {
    constructor() {
        this.db = null;
        this.s3 = null;
        this.bucketName = 's3db';
        this.fileName = 'libri.parquet'; // File per i libri
        this.isInitialized = false;
        this.isHandlingSchemaConflict = false;
    }

    // Inizializza DuckDB e S3
    async initialize() {
        if (this.isInitialized) return;

        try {
            // Aspetta che DuckDB sia disponibile
            while (!window.duckdb) {
                await new Promise(resolve => setTimeout(resolve, 100));
            }

            // Inizializza DuckDB con la nuova API
            const JSDELIVR_BUNDLES = duckdb.getJsDelivrBundles();
            const bundle = await duckdb.selectBundle(JSDELIVR_BUNDLES);
            
            const worker = await duckdb.createWorker(bundle.mainWorker);
            const logger = new duckdb.ConsoleLogger();
            this.db = new duckdb.AsyncDuckDB(logger, worker);
            await this.db.instantiate(bundle.mainModule, bundle.pthreadWorker);

            // Ottieni client S3
            this.s3 = authManager.getS3Client();
            if (!this.s3) {
                throw new Error('Client S3 non disponibile');
            }

            // Ottieni il nome del file dalle credenziali (ora fisso per libri)
            console.log(`Utilizzando file database: ${this.fileName}`);

            // Crea la tabella se non esiste
            await this.createTable();
            
            // Carica i dati esistenti
            await this.loadFromS3();
            
            this.isInitialized = true;
            console.log('BookManager inizializzato con successo');
            
        } catch (error) {
            console.error('Errore nell\'inizializzazione:', error);
            throw error;
        }
    }

    // Crea la tabella libri
    async createTable() {
        const conn = await this.db.connect();
        try {
            await conn.query(`
                CREATE SEQUENCE IF NOT EXISTS libri_id_seq START 1
            `);
            
            await conn.query(`
                CREATE TABLE IF NOT EXISTS libri (
                    id INTEGER PRIMARY KEY DEFAULT nextval('libri_id_seq'),
                    nome TEXT NOT NULL,
                    numero INTEGER DEFAULT 1,
                    isbn TEXT NOT NULL UNIQUE,
                    prezzo_vendita REAL DEFAULT 0.0,
                    autori TEXT,
                    cover_url TEXT,
                    last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            `);
            
        } finally {
            await conn.close();
        }
    }

    // Versione corretta del caricamento
    async loadFromS3() {
        try {
            const params = {
                Bucket: this.bucketName,
                Key: this.fileName
            };
            
            const data = await this.s3.getObject(params).promise();
            const parquetData = new Uint8Array(data.Body);
            
            await this.db.registerFileBuffer(this.fileName, parquetData);
            
            const conn = await this.db.connect();
            
            try {
                // Prima verifica la struttura del file Parquet
                const schemaResult = await conn.query(`
                    DESCRIBE SELECT * FROM read_parquet('${this.fileName}') LIMIT 1
                `);
                
                console.log('Schema del file Parquet:', schemaResult.toArray());
                
                // Verifica se ci sono dati validi nel file
                const checkResult = await conn.query(`
                    SELECT COUNT(*) as count 
                    FROM read_parquet('${this.fileName}') 
                    WHERE nome IS NOT NULL AND nome != '' 
                    AND isbn IS NOT NULL AND isbn != ''
                `);
                
                const validRowCount = checkResult.toArray()[0].count;
                
                if (validRowCount > 0) {
                    // Inserisci i dati gestendo correttamente i NULL
                    await conn.query(`
                        INSERT INTO libri (nome, numero, isbn, prezzo_vendita, autori, last_updated)
                        SELECT 
                            TRIM(nome) as nome,
                            COALESCE(numero, 1) as numero,
                            TRIM(isbn) as isbn,
                            COALESCE(prezzo_vendita, 0.0) as prezzo_vendita,
                            TRIM(autori) as autori,
                            COALESCE(last_updated, CURRENT_TIMESTAMP) as last_updated
                        FROM read_parquet('${this.fileName}')
                        WHERE nome IS NOT NULL AND nome != '' AND TRIM(nome) != ''
                        AND isbn IS NOT NULL AND isbn != '' AND TRIM(isbn) != ''
                        ON CONFLICT (isbn) DO UPDATE SET
                            numero = libri.numero + 1,
                            last_updated = CURRENT_TIMESTAMP
                    `);
                    
                    console.log(`Caricati ${validRowCount} libri validi da S3`);
                } else {
                    console.log('Nessun dato valido trovato nel file Parquet');
                }
            } finally {
                await conn.close();
            }
            
        } catch (error) {
            if (error.code === 'NoSuchKey') {
                console.log('File Parquet non trovato su S3, inizializzo con tabella vuota');
            } else {
                console.error('Errore nel caricamento da S3:', error);
                // Previeni il loop infinito
                if (!this.isHandlingSchemaConflict && 
                    (error.message.includes('schema') || 
                     error.message.includes('column') || 
                     error.message.includes('Binder Error') || 
                     error.message.includes('NOT NULL constraint'))) {
                    console.log('Ricreando la tabella per risolvere conflitti di schema...');
                    await this.handleSchemaConflict();
                }
            }
        }
    }

    // Metodo corretto per gestire conflitti di schema
    async handleSchemaConflict() {
        if (this.isHandlingSchemaConflict) {
            console.log('Gestione conflitto schema già in corso, saltando...');
            return;
        }
        
        this.isHandlingSchemaConflict = true;
        
        try {
            const conn = await this.db.connect();
            try {
                // Elimina la tabella esistente
                await conn.query('DROP TABLE IF EXISTS libri');
                await conn.query('DROP SEQUENCE IF EXISTS libri_id_seq');
                
                // Ricrea la tabella con la struttura corretta
                await this.createTable();
                
                console.log('Tabella ricreata con successo');
                
                // Prova a caricare solo i dati validi dal Parquet
                try {
                    const params = {
                        Bucket: this.bucketName,
                        Key: this.fileName
                    };
                    
                    const data = await this.s3.getObject(params).promise();
                    const parquetData = new Uint8Array(data.Body);
                    
                    await this.db.registerFileBuffer(this.fileName, parquetData);
                    
                    // Inserisci solo i dati validi, ignorando l'ID dal file
                    await conn.query(`
                        INSERT INTO libri (nome, numero, isbn, prezzo_vendita, autori, last_updated)
                        SELECT 
                            TRIM(nome) as nome,
                            COALESCE(numero, 1) as numero,
                            TRIM(isbn) as isbn,
                            COALESCE(prezzo_vendita, 0.0) as prezzo_vendita,
                            TRIM(autori) as autori,
                            COALESCE(last_updated, CURRENT_TIMESTAMP) as last_updated
                        FROM read_parquet('${this.fileName}')
                        WHERE nome IS NOT NULL AND nome != '' AND TRIM(nome) != ''
                        AND isbn IS NOT NULL AND isbn != '' AND TRIM(isbn) != ''
                    `);
                    
                    console.log('Dati ricaricati con successo dopo la ricreazione della tabella');
                } catch (loadError) {
                    console.log('Impossibile ricaricare i dati dal Parquet, continuando con tabella vuota:', loadError.message);
                }
                
            } finally {
                await conn.close();
            }
        } catch (error) {
            console.error('Errore nella ricreazione della tabella:', error);
        } finally {
            this.isHandlingSchemaConflict = false;
        }
    }

    // Salva i dati su S3 (versione semplificata)
    async saveToS3() {
        try {
            const conn = await this.db.connect();
            
            try {
                // Esporta i dati in formato Parquet
                await conn.query(`
                    COPY (SELECT * FROM libri ORDER BY id) 
                    TO '${this.fileName}' (FORMAT PARQUET)
                `);
            } finally {
                await conn.close();
            }
            
            // Leggi il file generato direttamente
            const parquetBuffer = await this.db.copyFileToBuffer(this.fileName);
            
            if (parquetBuffer) {
                // Carica su S3
                const params = {
                    Bucket: this.bucketName,
                    Key: this.fileName,
                    Body: parquetBuffer,
                    ContentType: 'application/octet-stream'
                };
                
                await this.s3.upload(params).promise();
                console.log('Dati salvati su S3 con successo');
            } else {
                throw new Error('Impossibile leggere il file Parquet generato');
            }
        } catch (error) {
            console.error('Errore nel salvataggio su S3:', error);
            throw error;
        }
    }

    async addBook(nome, isbn, prezzo_vendita = 0.0, autori = '', cover_url = '') {
        const conn = await this.db.connect();
        try {
            // Escape delle virgolette singole per sicurezza SQL
            const escapedNome = nome.replace(/'/g, "''");
            const escapedIsbn = isbn.replace(/'/g, "''");
            const escapedAutori = autori.replace(/'/g, "''");
            const escapedCoverUrl = cover_url.replace(/'/g, "''");
            
            // Controlla se il libro esiste già
            const existingResult = await conn.query(`
                SELECT id, numero FROM libri WHERE isbn = '${escapedIsbn}'
            `);
            
            if (existingResult.toArray().length > 0) {
                // Il libro esiste già, incrementa il numero di copie
                const existing = existingResult.toArray()[0];
                await conn.query(`
                    UPDATE libri 
                    SET numero = numero + 1, last_updated = CURRENT_TIMESTAMP 
                    WHERE isbn = '${escapedIsbn}'
                `);
                console.log(`Incrementato numero copie per ISBN ${isbn}: ${existing.numero + 1}`);
            } else {
                // Nuovo libro
                await conn.query(`
                    INSERT INTO libri (nome, isbn, numero, prezzo_vendita, autori, cover_url)
                    VALUES ('${escapedNome}', '${escapedIsbn}', 1, ${prezzo_vendita}, '${escapedAutori}', '${escapedCoverUrl}')
                `);
                console.log(`Aggiunto nuovo libro: ${nome}`);
            }
            
            // Salva automaticamente su S3 dopo l'aggiunta
            await this.saveToS3();
            
            return true;
        } catch (error) {
            console.error('Errore nell\'aggiunta del libro:', error);
            return false;
        } finally {
            await conn.close();
        }
    }

    async deleteBook(isbn) {
        const conn = await this.db.connect();
        try {
            const escapedIsbn = isbn.replace(/'/g, "''");
            await conn.query(`DELETE FROM libri WHERE isbn = '${escapedIsbn}'`);
            
            // Salva automaticamente su S3 dopo l'eliminazione
            await this.saveToS3();
            
        } finally {
            await conn.close();
        }
    }

    async updateBookCopies(isbn, newNumber) {
        const conn = await this.db.connect();
        try {
            const escapedIsbn = isbn.replace(/'/g, "''");
            
            await conn.query(`
                UPDATE libri 
                SET numero = ${newNumber}, last_updated = CURRENT_TIMESTAMP 
                WHERE isbn = '${escapedIsbn}'
            `);
            
            // Salva automaticamente su S3
            await this.saveToS3();
            
            return true;
        } catch (error) {
            console.error('Errore nell\'aggiornamento del numero copie:', error);
            throw error;
        } finally {
            await conn.close();
        }
    }

    async updateBook(id, nome, isbn, numero, prezzo_vendita, autori) {
        const conn = await this.db.connect();
        try {
            const updateTime = new Date().toISOString();
            // Escape delle virgolette singole per sicurezza SQL
            const escapedNome = nome.replace(/'/g, "''");
            const escapedIsbn = isbn.replace(/'/g, "''");
            const escapedAutori = autori.replace(/'/g, "''");
            
            // Controlla se l'ISBN esiste già per un altro libro
            const existingResult = await conn.query(`
                SELECT id FROM libri WHERE isbn = '${escapedIsbn}' AND id != ${id}
            `);
            
            if (existingResult.toArray().length > 0) {
                throw new Error(`ISBN ${isbn} è già utilizzato da un altro libro`);
            }
            
            await conn.query(`
                UPDATE libri 
                SET nome = '${escapedNome}', 
                    isbn = '${escapedIsbn}',
                    numero = ${numero}, 
                    prezzo_vendita = ${prezzo_vendita},
                    autori = '${escapedAutori}',
                    last_updated = '${updateTime}'
                WHERE id = ${id}
            `);
            
            // Salva automaticamente su S3 dopo l'aggiornamento
            await this.saveToS3();
            
            return true;
        } catch (error) {
            console.error('Errore nell\'aggiornamento del libro:', error);
            throw error;
        } finally {
            await conn.close();
        }
    }

    async getAllBooks() {
        const conn = await this.db.connect();
        try {
            const result = await conn.query('SELECT * FROM libri ORDER BY last_updated DESC');
            return result.toArray();
        } catch (error) {
            console.error('Errore nel recupero dei libri:', error);
            return [];
        } finally {
            await conn.close();
        }
    }

    async searchBooks(searchTerm) {
        const conn = await this.db.connect();
        try {
            const result = await conn.query(`
                SELECT * FROM libri 
                WHERE nome ILIKE ? OR isbn ILIKE ? OR autori ILIKE ?
                ORDER BY last_updated DESC
            `, [`%${searchTerm}%`, `%${searchTerm}%`, `%${searchTerm}%`]);
            return result.toArray();
        } catch (error) {
            console.error('Errore nella ricerca:', error);
            return [];
        } finally {
            await conn.close();
        }
    }

    async getStats() {
        const conn = await this.db.connect();
        try {
            const result = await conn.query(`
                SELECT 
                    COUNT(*) as total,
                    SUM(numero) as total_copies,
                    AVG(prezzo_vendita) as avg_price,
                    COUNT(DISTINCT autori) as unique_authors,
                    SUM(prezzo_vendita * numero) as absolute_price,
                    SUM(prezzo_vendita * numero) / 2 as real_price
                FROM libri
            `);
            return result.toArray()[0];
        } catch (error) {
            console.error('Errore nel recupero delle statistiche:', error);
            return { total: 0, total_copies: 0, avg_price: 0, unique_authors: 0, absolute_price: 0, real_price: 0 };
        } finally {
            await conn.close();
        }
    }

    async getBookByIsbn(isbn) {
        const conn = await this.db.connect();
        try {
            const escapedIsbn = isbn.replace(/'/g, "''");
            const result = await conn.query(`SELECT * FROM libri WHERE isbn = '${escapedIsbn}'`);
            const books = result.toArray();
            return books.length > 0 ? books[0] : null;
        } catch (error) {
            console.error('Errore nel recupero del libro per ISBN:', error);
            return null;
        } finally {
            await conn.close();
        }
    }
}

// Crea un'istanza globale
const bookManager = new BookManager();