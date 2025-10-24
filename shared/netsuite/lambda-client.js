// shared/netsuite/lambda-client.js
// NetSuite Lambda integration - extracted from Plant 6 working code

const axios = require('axios');

class NetSuiteLambdaClient {
    constructor() {
        this.baseURL = 'https://l9r1yilfwa.execute-api.us-east-1.amazonaws.com/prod/api/ns/827395';
        this.batchSize = 3; // Process 3 work orders at a time (Plant 6 proven pattern)
    }

    /**
     * Get closed work orders from NetSuite
     * Uses exact Plant 6 implementation
     */
    async getClosedWorkOrders() {
        try {
            console.log('Fetching closed work orders from NetSuite...');
            
            const data = JSON.stringify({
                "module": "../common/workorder",
                "command": "getClosedWO",
                "data": {}
            });

            const response = await axios.post(this.baseURL, data, {
                headers: {
                    'Content-Type': 'application/json'
                }
            });

            const payload = response.data.data;
            const orders = payload.orders;

            console.log(`Retrieved ${orders.length} closed work orders from NetSuite`);
            
            return {
                orders: orders,
                dateRange: {
                    start: payload.start,
                    end: payload.end
                }
            };
            
        } catch (error) {
            console.error('Error fetching closed work orders:', error.message);
            throw error;
        }
    }

     // ADD THIS METHOD HERE:
    /**
     * Get all inventory items from NetSuite
     * For dynamic component code mapping
     */
    async getAllInventoryItems() {
        try {
            console.log('Fetching all inventory items from NetSuite...');
            
            const data = JSON.stringify({
                "module": "../common/workorder",
                "command": "getAllInventoryItems", 
                "data": {}
            });

            const response = await axios.post(this.baseURL, data, {
                headers: {
                    'Content-Type': 'application/json'
                }
            });

            const result = response.data.data;
            console.log(`Retrieved ${result.count} inventory items from NetSuite`);
            
            return result;
            
        } catch (error) {
            console.error('Error fetching inventory items:', error.message);
            throw error;
        }
    }

    /**
     * Get eligible pigment work orders from NetSuite
     * Returns work orders with sync1=true, sync2=false, close date >= yesterday
     */
    async getEligiblePigmentWorkOrders(plantId) {
        try {
            console.log('Fetching eligible pigment work orders from NetSuite...');

            const data = JSON.stringify({
                "module": "../common/workorder",
                "command": "getEligiblePigmentWorkOrders",
                "data": { plantId: plantId }
            });

            const response = await axios.post(this.baseURL, data, {
                headers: {
                    'Content-Type': 'application/json'
                }
            });

            console.log('=== DEBUG: Full NetSuite Response ===');
            console.log(JSON.stringify(response.data, null, 2));
            console.log('=== END DEBUG ===');

            const orders = response.data.data?.orders || [];
            console.log(`Retrieved ${orders.length} eligible pigment work orders from NetSuite`);

            return { orders: orders };

        } catch (error) {
            console.error('Error fetching eligible pigment work orders:', error.message);
            throw error;
        }
    }

    /**
     * Update pigment quantities for work orders
     */
    async updatePigmentQuantities(workOrders) {
        try {
            console.log(`Updating pigment quantities for ${workOrders.length} work orders...`);

            const data = JSON.stringify({
                "module": "../common/workorder",
                "command": "updatePigmentQuantities",
                "data": { workOrders: workOrders }
            });

            const response = await axios.post(this.baseURL, data, {
                headers: {
                    'Content-Type': 'application/json'
                }
            });

            console.log('Pigment update response:', response.data);
            return response.data;

        } catch (error) {
            console.error('Error updating pigment quantities:', error.message);
            throw error;
        }
    }

    /**
     * Update work orders with material consumption data
     * Uses Plant 6 batch processing (3 work orders at a time)
     */
    async updateWorkOrders(workOrders) {
        const results = [];
        
        console.log(`Processing ${workOrders.length} work orders in batches of ${this.batchSize}`);
        
        // Process in batches of 3 (Plant 6 pattern)
        for (let i = 0; i < workOrders.length; i += this.batchSize) {
            const batch = workOrders.slice(i, i + this.batchSize);
            
            try {
                console.log(`Processing batch ${Math.floor(i/this.batchSize) + 1}: ${batch.length} work orders`);
                
                const batchResult = await this.processBatch(batch);
                
                // FIX: Safe handling - ensure batchResult is an array before spreading
                if (Array.isArray(batchResult)) {
                    results.push(...batchResult);
                } else if (batchResult) {
                    results.push(batchResult);
                }
                
                // Brief delay between batches
                if (i + this.batchSize < workOrders.length) {
                    await this.delay(1000);
                }
                
            } catch (error) {
                console.error(`Error processing batch ${Math.floor(i/this.batchSize) + 1}:`, error.message);
                // Continue with next batch even if one fails
            }
        }
        
        return results;
    }

    /**
     * Process a batch of work orders
     * Uses exact Plant 6 request format
     */
    async processBatch(workOrders) {
        const data = JSON.stringify({
            "module": "../common/workorder",
            "command": "updateClosedWO",
            "data": {
                workorders: workOrders
            }
        });

        console.log(`Sending batch of ${workOrders.length} work orders to NetSuite`);
        console.log('Sample work order:', JSON.stringify(workOrders[0], null, 2));

        const response = await axios.post(this.baseURL, data, {
            headers: {
                'Content-Type': 'application/json'
            }
        });

        console.log('Batch completed successfully');
        return response.data;
    }

    /**
     * Utility function for delays
     */
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

module.exports = NetSuiteLambdaClient;