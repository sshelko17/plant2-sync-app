// plant2/pigment-sync.js
// Plant 2 Pigment Sync Application
// Queries NetSuite for eligible work orders and processes pigment CSV files

const fs = require('fs').promises;
const path = require('path');
const csv = require('csv-parser');
const NetSuiteLambdaClient = require('../shared/netsuite/lambda-client');

const CONFIG = {
    dataDirectory: 'C:\\Advantage\\granumatdata',
    plantId: 'plant2',
    checkInterval: 30 * 60 * 1000, // 30 minutes
    windowDays: 60 // Look back 60 days from close date
};

class Plant2PigmentSync {
    constructor() {
        this.client = new NetSuiteLambdaClient();
        console.log('Plant 2 Pigment Sync initialized');
    }

    async start() {
        console.log('=== Plant 2 Pigment Sync Starting ===');
        console.log(`Data Directory: ${CONFIG.dataDirectory}`);
        console.log(`Check Interval: ${CONFIG.checkInterval / 1000 / 60} minutes`);
        console.log(`Plant ID: ${CONFIG.plantId}`);

        // Run immediately on startup
        await this.processBatch();

        console.log('\nTest run complete - exiting');
        process.exit(0);  // ADD THIS

        // Then run on schedule
        //setInterval(() => this.processBatch(), CONFIG.checkInterval);
    }

    async processBatch() {
        try {
            console.log('\n=== Starting Pigment Sync Batch ===');
            console.log(`Timestamp: ${new Date().toISOString()}`);

            // Query NetSuite for eligible work orders (filtered by NetSuite)
            const response = await this.client.getEligiblePigmentWorkOrders(CONFIG.plantId);
            const eligibleOrders = response.orders;

            if (!eligibleOrders || eligibleOrders.length === 0) {
                console.log('No eligible work orders found for pigment sync');
                return;
            }

            console.log(`Found ${eligibleOrders.length} eligible work orders for pigment sync`);

            // TESTING: Only process first 2 work orders
            const testOrders = eligibleOrders.slice(0, 2);
            console.log(`\n*** TESTING MODE: Processing only ${testOrders.length} work orders ***\n`);

            // Process each work order
            for (const order of testOrders) {  // Changed from eligibleOrders to testOrders
                await this.processWorkOrder(order);
            }

            // Process each work order
            //for (const order of eligibleOrders) {
            //    await this.processWorkOrder(order);
            //}

            console.log('=== Pigment Sync Batch Complete ===\n');

        } catch (error) {
            console.error('Error in processBatch:', error);
        }
    }

    async processWorkOrder(order) {
        try {
            const workOrderNumber = order.workcenter || order.WorkCenter;
            const closeDate = new Date(order.enddate || order.closeDate);
            
            console.log(`\nProcessing Work Order: ${workOrderNumber}`);
            console.log(`Close Date: ${closeDate.toISOString().split('T')[0]}`);
            
            const allFiles = await this.getCSVFiles();
            console.log(`Found ${allFiles.length} total CSV files`);
            
            const filteredFiles = this.filterFilesWithinWindow(allFiles, closeDate, CONFIG.windowDays);
            console.log(`Filtered to ${filteredFiles.length} files within 60-day window`);
            
            if (filteredFiles.length === 0) {
                console.log(`No CSV files found within window for WO ${workOrderNumber}`);  // CHANGED
                return;
            }
            
            const pigmentData = await this.parseFilesForWorkOrder(filteredFiles, workOrderNumber);
            
            if (pigmentData.length === 0) {
                console.log(`No pigment data found for WO ${workOrderNumber}`);  // CHANGED
                return;
            }
            
            const aggregatedData = this.aggregateByColor(pigmentData);
            console.log(`Aggregated into ${aggregatedData.length} color totals`);
            
            const netsuiteItems = this.mapToNetSuiteItems(workOrderNumber, aggregatedData);  // CHANGED
            
            await this.sendToNetSuite([{
                workOrderNumber: workOrderNumber,  // CHANGED
                plantId: CONFIG.plantId,
                items: netsuiteItems
            }]);
            
            console.log(`✓ Successfully processed WO ${workOrderNumber}`);  // CHANGED
        } catch (error) {
            console.error(`Error processing work order ${workOrderNumber}:`, error);  // CHANGED
        }
    }

    parseDateFromFilename(filename) {
        // Extract date from filename like L251002.csv
        // Format: LYYMMDD.csv
        const match = filename.match(/L(\d{2})(\d{2})(\d{2})\.csv/i);
        if (!match) return null;

        const [, yy, mm, dd] = match;
        const year = 2000 + parseInt(yy);
        const month = parseInt(mm);
        const day = parseInt(dd);

        return new Date(year, month - 1, day); // month is 0-indexed
    }

    filterFilesWithinWindow(files, closeDate, windowDays) {
        const windowStart = new Date(closeDate);
        windowStart.setDate(windowStart.getDate() - windowDays);

        const windowEnd = new Date(closeDate);
        windowEnd.setDate(windowEnd.getDate() + 1); // Add 1 day buffer

        console.log(`Window: ${windowStart.toISOString().split('T')[0]} to ${windowEnd.toISOString().split('T')[0]}`);

        return files.filter(file => {
            const fileDate = this.parseDateFromFilename(file);
            if (!fileDate) return false;

            const inWindow = fileDate >= windowStart && fileDate <= windowEnd;
            return inWindow;
        });
    }

    async getCSVFiles() {
        try {
            const files = await fs.readdir(CONFIG.dataDirectory);
            return files.filter(f => f.match(/L\d{6}\.csv/i));
        } catch (error) {
            console.error('Error reading data directory:', error);
            return [];
        }
    }

    async parseFilesForWorkOrder(files, workOrderNumber) {
        const allData = [];
        let isFirst = true;  // ADD THIS

        for (const file of files) {
            const filePath = path.join(CONFIG.dataDirectory, file);
            const fileData = await this.parseCSV(filePath, workOrderNumber, isFirst);  // PASS isFirst
            isFirst = false;  // Only first file gets true
            allData.push(...fileData);
        }

        console.log(`Found ${allData.length} pigment records for WO ${workOrderNumber}`);
        return allData;
    }

parseCSV(filePath, targetWorkOrder, isFirstFile = false) {
    return new Promise((resolve, reject) => {
        const results = [];
        const stream = require('fs').createReadStream(filePath);
        let headerLogged = false;  // DEFINE IT HERE

        stream
            .pipe(csv())
            .on('data', (row) => {
                // DEBUG: Log first row to see actual column structure
                if (isFirstFile && !headerLogged) {
                    console.log('\n=== DEBUG: First CSV row ===');
                    console.log('Available columns:', Object.keys(row));
                    console.log('All values:', row);
                    console.log('=== END DEBUG ===\n');
                    headerLogged = true;
                }

                const workOrder = row['_11'];
                const color = row['Color'];
                const actual = parseFloat(row['Actual'] || 0);

                if (workOrder === targetWorkOrder && color && actual > 0) {
                    results.push({ workOrder, color, actual });
                }
            })
            .on('end', () => resolve(results))
            .on('error', (error) => {
                console.error(`Error parsing ${filePath}:`, error);
                resolve([]); // Continue processing other files
            });
    });
}

    aggregateByColor(data) {
        const aggregated = {};

        data.forEach(item => {
            const key = item.color;
            if (!aggregated[key]) {
                aggregated[key] = {
                    color: item.color,
                    totalQuantity: 0
                };
            }
            aggregated[key].totalQuantity += item.actual;
        });

        return Object.values(aggregated);
    }

    mapToNetSuiteItems(workOrderNumber, aggregatedData) {
        // Plant 2 Pigment Mapping
        const colorMapping = {
            '1': [{ itemId: '10320', componentId: '99000010' }], // Ruby Red
            '2': [{ itemId: '10774', componentId: '99000009' }], // Pearl Black
            '3': [{ itemId: '10318', componentId: '99000018' }], // Green Oxide
            '4': [{ itemId: '10316', componentId: '99000017' }], // Cobalt Blue
            '5': [{ itemId: '10319', componentId: '99000011' }], // Onyx Black
            '6': [{ itemId: '10321', componentId: '99000012' }], // Rust
            '7': [{ itemId: '10317', componentId: '99000015' }]  // Maize Yellow
        };

        const items = [];

        aggregatedData.forEach(({ color, totalQuantity }) => {
            const mapping = colorMapping[color];

            if (!mapping) {
                console.warn(`No mapping found for color ${color}`);
                return;
            }

            // For Plant 2, each color maps to single item
            mapping.forEach(({ itemId, componentId }) => {
                items.push({
                    itemId,
                    componentId,
                    quantity: totalQuantity
                });
            });
        });

        console.log(`Mapped ${items.length} pigment items for WO ${workOrderNumber}`);
        return items;
    }

    async sendToNetSuite(workOrders) {
        try {
            console.log('Sending pigment data to NetSuite...');
            const result = await this.client.updatePigmentQuantities(workOrders);
            console.log('✓ Successfully sent pigment data to NetSuite');
            return result;
        } catch (error) {
            console.error('Error sending to NetSuite:', error);
            throw error;
        }
    }
}

// Start the application
const app = new Plant2PigmentSync();
app.start().catch(error => {
    console.error('Fatal error starting Plant 2 Pigment Sync:', error);
    process.exit(1);
});

// Graceful shutdown
process.on('SIGINT', () => {
    console.log('\nShutting down Plant 2 Pigment Sync...');
    process.exit(0);
});

process.on('SIGTERM', () => {
    console.log('\nShutting down Plant 2 Pigment Sync...');
    process.exit(0);
});