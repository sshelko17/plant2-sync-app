// plant2/app.js
// Plant 2 Material Sync Application - Scheduled Batch Processing
// Processes single usage.xls file with moving date range approach
// custbody_cp_batching_sync handled by NetSuite workorder.js

const cron = require('node-cron');
const fs = require('fs').promises;
const path = require('path');

// Shared modules
const NetSuiteLambdaClient = require('../shared/netsuite/lambda-client');

// Plant 2 specific modules
const Plant2ExcelProcessor = require('./csv-processor');

class Plant2MaterialSync {
    constructor() {
        this.netSuiteClient = new NetSuiteLambdaClient();
        this.excelProcessor = new Plant2ExcelProcessor();
        
        this.logFile = path.join(__dirname, 'plant2-material-sync-log.txt');
        this.dataFile = 'C:\\Advantage\\usage.xls';
        this.isRunning = false;
        this.cronJob = null;
    }

    /**
     * Initialize the application
     */
    async initialize() {
        try {
            console.log('=== Plant 2 Material Sync Initialization ===');
            this.log('Application starting in SCHEDULED MODE...');

            // Check if usage.xls exists
            await this.checkDataFile();

            console.log('Plant 2 Material Sync initialized successfully');
            console.log('Plant 2 will send component codes directly to NetSuite');
            console.log('NetSuite plant2MappingObj will handle component → internal ID mapping');
            console.log('Running in SCHEDULED MODE - processes usage.xls every 30 minutes');
            console.log('Uses moving date range approach like SQL plants (Plants 4 & 6)');
            this.log('Initialization completed successfully - SCHEDULED MODE ENABLED');

        } catch (error) {
            console.error('Initialization failed:', error.message);
            this.log(`Initialization failed: ${error.message}`);
            throw error;
        }
    }

    /**
     * Check if usage.xls exists
     */
    async checkDataFile() {
        try {
            await fs.access(this.dataFile);
            console.log(`Data file ready: ${this.dataFile}`);
        } catch (error) {
            console.warn(`Data file not found: ${this.dataFile}`);
            console.log('Will wait for file to be created by Plant-2-usage.bat');
        }
    }

    /**
     * Start the scheduled batch processing service
     */
    async start() {
        try {
            this.isRunning = true;
            console.log('Starting Plant 2 Scheduled Batch Processing Service');
            this.log('Scheduled service started - running every 30 minutes');

            // Run initial batch processing immediately
            console.log('Running initial batch processing...');
            await this.processBatch();

            // Schedule to run every 30 minutes
            this.cronJob = cron.schedule('*/30 * * * *', async () => {
                console.log('\nScheduled batch processing started...');
                this.log('Scheduled batch processing triggered');
                await this.processBatch();
            });

            console.log('Plant 2 Scheduled Batch Processing Service is running');
            console.log('Next processing will occur in 30 minutes');
            
        } catch (error) {
            console.error('Failed to start service:', error.message);
            this.log(`Service start failed: ${error.message}`);
            this.isRunning = false;
        }
    }

    /**
     * Stop the service
     */
    stop() {
        this.isRunning = false;
        
        if (this.cronJob) {
            this.cronJob.destroy();
            console.log('Scheduled job stopped');
        }
        
        console.log('Plant 2 Scheduled Batch Processing Service stopped');
        this.log('Scheduled service stopped');
    }

    /**
     * Process batch using moving date range approach (like SQL plants)
     */
    async processBatch() {
        try {
            const startTime = new Date();
            console.log(`\nStarting batch processing at ${startTime.toLocaleString()}`);
            this.log(`Batch processing started at ${startTime.toISOString()}`);

            // STEP 1: Check if usage.xls exists
            try {
                await fs.access(this.dataFile);
            } catch (error) {
                console.log('usage.xls not found - waiting for Plant-2-usage.bat to create it');
                this.log('usage.xls not found - skipping this cycle');
                return;
            }

            // STEP 2: Get closed work orders from NetSuite that haven't been batch synced yet
            console.log('Fetching unsynced closed work orders from NetSuite...');
            const netSuiteResponse = await this.netSuiteClient.getClosedWorkOrders();
            const unsyncedWorkOrders = netSuiteResponse.orders;
            
            console.log(`NetSuite has ${unsyncedWorkOrders.length} unsynced closed work orders`);
            
            if (unsyncedWorkOrders.length === 0) {
                console.log('No unsynced work orders in NetSuite - nothing to process');
                this.log('No unsynced work orders found');
                return;
            }

            // STEP 3: Process usage.xls to get Plant 2 work order data
            console.log('Processing usage.xls...');
            const plant2WorkOrders = await this.excelProcessor.processExcelFile(this.dataFile);
            
            if (!plant2WorkOrders || plant2WorkOrders.length === 0) {
                console.log('No work orders found in usage.xls');
                this.log('No work orders in usage.xls');
                return;
            }

            console.log(`Found ${plant2WorkOrders.length} work orders in usage.xls`);

            // STEP 4: Match Plant 2 work orders with NetSuite unsynced work orders
            const matchedWorkOrders = [];
            
            for (const plant2WO of plant2WorkOrders) {

            // TESTING: Only process WO18729
            //if (plant2WO.workOrderId !== 'WO18729') {
            //    console.log(`Skipping ${plant2WO.workOrderId} - testing WO18729 only`);
            //    continue;
            //}

                // Extract numeric ID from Plant 2 work order (WO18729 → 12597)
                const numericId = plant2WO.workOrderId.replace(/^W?O?/i, '');
                
                // Find matching NetSuite work order
                const netSuiteWO = unsyncedWorkOrders.find(nsWO => 
                    (nsWO.workcenter || nsWO.WorkCenter) === numericId
                );
                
                if (netSuiteWO) {
                    console.log(`Found matching unsynced work order: ${plant2WO.workOrderId} → ${numericId} (Internal ID: ${netSuiteWO.internalid})`);
                    
                    // Add NetSuite info to Plant 2 work order
                    plant2WO.netSuiteInternalId = netSuiteWO.internalid;
                    plant2WO.netSuiteWorkcenter = numericId;
                    matchedWorkOrders.push(plant2WO);
                } else {
                    console.log(`No matching unsynced NetSuite work order for: ${plant2WO.workOrderId} → ${numericId}`);
                }
            }

            // STEP 5: Sync matched work orders to NetSuite
            if (matchedWorkOrders.length > 0) {
                console.log(`Syncing ${matchedWorkOrders.length} matched work orders to NetSuite...`);
                await this.syncWorkOrders(matchedWorkOrders);
            } else {
                console.log('No work orders to sync - all work orders already processed or not closed in NetSuite');
            }

            const endTime = new Date();
            const duration = Math.round((endTime - startTime) / 1000);
            
            console.log(`\nBatch processing completed in ${duration} seconds`);
            console.log(`Summary: ${matchedWorkOrders.length} synced from ${plant2WorkOrders.length} total in usage.xls`);
            console.log(`Next processing in 30 minutes`);
            
            this.log(`Batch completed: ${matchedWorkOrders.length} synced from ${plant2WorkOrders.length} total, duration: ${duration}s`);

        } catch (error) {
            console.error('Error during batch processing:', error.message);
            this.log(`Batch processing error: ${error.message}`);
        }
    }

    /**
     * Sync work orders to NetSuite
     */
    async syncWorkOrders(workOrders) {
        try {
            // Process each work order
            const processedWorkOrders = [];

            for (const workOrder of workOrders) {
                const processedWO = await this.processWorkOrder(workOrder);
                if (processedWO) {
                    processedWorkOrders.push(processedWO);
                }
            }

            if (processedWorkOrders.length > 0) {
                console.log('\nPRODUCTION MODE: Syncing to NetSuite...');
                
                // PRODUCTION MODE: Actually sync to NetSuite
                // custbody_cp_batching_sync will be set automatically by NetSuite workorder.js
                const results = await this.netSuiteClient.updateWorkOrders(processedWorkOrders);
                console.log(`Successfully synced ${processedWorkOrders.length} work orders to NetSuite`);
                console.log(`NetSuite workorder.js automatically marked as batch sync'd (custbody_cp_batching_sync = true)`);
                
                this.log(`Successfully synced ${processedWorkOrders.length} work orders (auto-marked as batch sync'd)`);
            }

        } catch (error) {
            console.error('Error syncing work orders:', error.message);
            this.log(`Sync error: ${error.message}`);
        }
    }

    /**
     * Process individual work order - send component codes directly to NetSuite
     */
    async processWorkOrder(workOrder) {
        try {
            console.log(`\nProcessing work order: ${workOrder.workOrderId}`);
            console.log(`   Materials found: ${workOrder.materials.length}`);

            // Send component codes directly to NetSuite (no translation)
            const netSuiteItems = [];
            
            workOrder.materials.forEach(material => {
                netSuiteItems.push({
                    name: material.component,    // Send component code directly (e.g., "99000001")
                    qty: material.quantity       // ACTUAL_USE quantity in pounds
                });
                console.log(`  Component ${material.component} → ${material.quantity} lbs (direct)`);
            });

            if (netSuiteItems.length === 0) {
                console.log(`ℹ️ No materials found for work order ${workOrder.workOrderId} (may not have materials yet)`);
                return null;
            }

            // Format for NetSuite with component codes and Plant 2 ID
            // custbody_cp_batching_sync will be set automatically by NetSuite workorder.js
            const netSuiteWorkOrder = {
                internalid: workOrder.netSuiteInternalId,  // NetSuite work order internal ID
                workcenter: workOrder.netSuiteWorkcenter,  // Workcenter number (12597)
                plantId: "plant2",                         // Plant identifier for NetSuite processing
                items: netSuiteItems                       // Material items with component codes
            };

            console.log(`Formatted work order for NetSuite:`);
            console.log(`   Internal ID: ${netSuiteWorkOrder.internalid}`);
            console.log(`   Work Center: ${netSuiteWorkOrder.workcenter}`);
            console.log(`   Plant ID: ${netSuiteWorkOrder.plantId}`);
            console.log(`   Materials: ${netSuiteItems.length} component codes`);
            console.log(`   Sample item: ${JSON.stringify(netSuiteItems[0])}`);

            return netSuiteWorkOrder;

        } catch (error) {
            console.error(`Error processing work order ${workOrder.workOrderId}:`, error.message);
            this.log(`Processing error for ${workOrder.workOrderId}: ${error.message}`);
            return null;
        }
    }

    /**
     * Log messages to file
     */
    async log(message) {
        const timestamp = new Date().toISOString();
        const logEntry = `${timestamp} - ${message}\n`;
        
        try {
            await fs.appendFile(this.logFile, logEntry);
        } catch (error) {
            console.error('Logging error:', error.message);
        }
    }

    /**
     * Get application status
     */
    getStatus() {
        return {
            isRunning: this.isRunning,
            mode: 'scheduled',
            dataFile: this.dataFile,
            nextRun: this.cronJob ? this.cronJob.getStatus() : null
        };
    }
}

// Application entry point
async function main() {
    const app = new Plant2MaterialSync();
    
    try {
        await app.initialize();
        await app.start();
        
        // Handle graceful shutdown
        process.on('SIGINT', () => {
            console.log('\nReceived SIGINT, shutting down gracefully...');
            app.stop();
            process.exit(0);
        });

        process.on('SIGTERM', () => {
            console.log('\nReceived SIGTERM, shutting down gracefully...');
            app.stop();
            process.exit(0);
        });

    } catch (error) {
        console.error('Application failed to start:', error.message);
        process.exit(1);
    }
}

// Start the application if this file is run directly
if (require.main === module) {
    main();
}

module.exports = Plant2MaterialSync;