const express = require('express');
const prisma = require('../prismaClient');
const { requireAuth } = require('../auth');

const router = express.Router();

function requireTransport(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  const dept = String(req.user.department || '').toLowerCase();
  if (dept !== 'transport' && dept !== 'it' && dept !== 'superadmin') {
    return res.status(403).json({ error: 'Only Transport and IT can access this' });
  }
  next();
}

// FLEET
router.get('/fleet', requireAuth, requireTransport, async (req, res) => {
  try {
    const vehicles = await prisma.transportVehicle.findMany({ orderBy: { regNumber: 'asc' } });
    res.json(vehicles);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/fleet', requireAuth, requireTransport, async (req, res) => {
  const { regNumber, type, status, odometer } = req.body;
  try {
    const vehicle = await prisma.transportVehicle.create({
      data: { regNumber, type, status: status || 'available', odometer: parseInt(odometer) || 0 }
    });
    res.status(201).json(vehicle);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.patch('/fleet/:id', requireAuth, requireTransport, async (req, res) => {
  try {
    const updated = await prisma.transportVehicle.update({
      where: { id: parseInt(req.params.id) },
      data: req.body
    });
    res.json(updated);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// TRIPS
router.get('/trips', requireAuth, requireTransport, async (req, res) => {
  try {
    const trips = await prisma.transportTrip.findMany({
      include: { vehicle: true },
      orderBy: { dispatchedAt: 'desc' },
      take: 50
    });
    res.json(trips);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/trips', requireAuth, requireTransport, async (req, res) => {
  const { vehicleId, tripType, destination, patientName, notes } = req.body;
  try {
    const trip = await prisma.transportTrip.create({
      data: { vehicleId: parseInt(vehicleId), tripType, destination, patientName, notes }
    });
    await prisma.transportVehicle.update({
      where: { id: parseInt(vehicleId) },
      data: { status: 'dispatched' }
    });
    res.status(201).json(trip);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.patch('/trips/:id/complete', requireAuth, requireTransport, async (req, res) => {
  const { odometer } = req.body;
  try {
    const trip = await prisma.transportTrip.update({
      where: { id: parseInt(req.params.id) },
      data: { status: 'completed', completedAt: new Date() }
    });
    
    const vehicleUpdate = { status: 'available' };
    if (odometer) vehicleUpdate.odometer = parseInt(odometer);

    await prisma.transportVehicle.update({
      where: { id: trip.vehicleId },
      data: vehicleUpdate
    });
    res.json(trip);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// FUEL
router.get('/fuel', requireAuth, requireTransport, async (req, res) => {
  try {
    const fuel = await prisma.fuelLog.findMany({
      include: { vehicle: true },
      orderBy: { createdAt: 'desc' },
      take: 50
    });
    res.json(fuel);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/fuel', requireAuth, requireTransport, async (req, res) => {
  const { vehicleId, liters, cost, currency, odometerAtFill } = req.body;
  try {
    const fuel = await prisma.fuelLog.create({
      data: {
        vehicleId: parseInt(vehicleId),
        liters: parseFloat(liters),
        cost: parseFloat(cost),
        currency: currency || 'USD',
        odometerAtFill: parseInt(odometerAtFill),
        loggedBy: req.user.fullName
      }
    });
    
    await prisma.transportVehicle.update({
      where: { id: parseInt(vehicleId) },
      data: { odometer: parseInt(odometerAtFill) }
    });
    
    res.status(201).json(fuel);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;