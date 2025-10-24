// Test single work order processing
const Plant3CSVProcessor = require('./csv-processor');

async function testSingleWorkOrder() {
    console.log('=== Testing Plant 3 Single Work Order Processing ===');
    console.log('Testing with CLOSED work order: WO19079');
    
    const processor = new Plant3CSVProcessor();
    
    try {
        // Process the full MOReport.csv
        const workOrders = await processor.processCSVFile('C:\\Advantage\\MOReport.csv');
        
        if (workOrders && workOrders.length > 0) {
            console.log(`\nFound ${workOrders.length} work orders total`);
            
            // Find WO19079 specifically (CLOSED work order)
            const testWO = workOrders.find(wo => wo.workOrderId === 'WO19079');
            
            if (testWO) {
                console.log('\n🎯 Found CLOSED test work order WO19079:');
                console.log(`   Date: ${testWO.moDateTime}`);
                console.log(`   Materials: ${testWO.materials.length}`);
                
                console.log('\n   📋 Materials breakdown:');
                testWO.materials.forEach(material => {
                    console.log(`   ✅ ${material.component} → ${material.quantity} lbs`);
                });
                
                console.log('\n   🚀 This would be sent to NetSuite as:');
                console.log('   {');
                console.log('     internalid: "[NetSuite Internal ID]",');
                console.log('     workcenter: "19079",');
                console.log('     plantId: "plant3",');
                console.log('     items: [');
                testWO.materials.forEach(material => {
                    console.log(`       { name: "${material.component}", qty: ${material.quantity} },`);
                });
                console.log('     ]');
                console.log('   }');
                
                console.log('\n✅ Single CLOSED work order test successful!');
                console.log('🔧 Ready to test NetSuite connection next');
            } else {
                console.log('❌ Could not find WO19079');
                console.log('Available work orders:');
                workOrders.slice(0, 5).forEach(wo => {
                    console.log(`   - ${wo.workOrderId} (${wo.moDateTime})`);
                });
            }
        } else {
            console.log('❌ No work orders processed');
        }
        
    } catch (error) {
        console.error('❌ Test failed:', error.message);
    }
}

testSingleWorkOrder();