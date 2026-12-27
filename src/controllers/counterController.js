const { run, get, all } = require('../config/sqlite');

const parsePositiveId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};

const handleSqliteError = (error, res, next) => {
  const msg = String(error.message || '');
  if (msg.includes('UNIQUE constraint failed')) {
    return res.status(409).json({ message: 'Duplicate value violates a unique constraint.' });
  }
  if (msg.includes('FOREIGN KEY constraint failed')) {
    return res.status(400).json({ message: 'Invalid department_id: referenced department does not exist.' });
  }
  if (msg.includes('CHECK constraint failed')) {
    return res.status(400).json({ message: 'Constraint validation failed for the provided value.' });
  }
  return next(error);
};

// Module 2: Departments (parent table)
const listDepartments = (_req, res, next) => {
  try {
    const departments = all(
      'SELECT id, name, building, created_at FROM departments ORDER BY name ASC'
    );
    return res.status(200).json({ count: departments.length, departments });
  } catch (error) {
    return next(error);
  }
};

const createDepartment = (req, res, next) => {
  try {
    const { name, building } = req.body;
    if (!name || !building) {
      return res.status(400).json({ message: 'name and building are required.' });
    }

    const result = run(
      'INSERT INTO departments (name, building) VALUES (?, ?)',
      [String(name).trim(), String(building).trim()]
    );

    const department = get(
      'SELECT id, name, building, created_at FROM departments WHERE id = ?',
      [result.lastInsertRowid]
    );

    return res.status(201).json({
      message: 'Department created successfully.',
      department,
    });
  } catch (error) {
    return handleSqliteError(error, res, next);
  }
};

// Module 2: Counters (child table) with INNER JOIN and full CRUD
const listCounters = (req, res, next) => {
  try {
    const { department } = req.query;
    const baseSql = `
      SELECT c.id, c.counter_code, c.is_active, c.department_id,
             d.name AS department_name, d.building, c.created_at
      FROM counters c
      INNER JOIN departments d ON c.department_id = d.id
    `;

    const counters = department
      ? all(`${baseSql} WHERE LOWER(d.name) = LOWER(?) ORDER BY c.counter_code ASC`, [String(department).trim()])
      : all(`${baseSql} ORDER BY c.counter_code ASC`);

    return res.status(200).json({ count: counters.length, counters });
  } catch (error) {
    return next(error);
  }
};

const getCounterById = (req, res, next) => {
  try {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      return res.status(400).json({ message: 'Invalid counter ID.' });
    }

    const counter = get(
      `SELECT c.id, c.counter_code, c.is_active, c.department_id,
              d.name AS department_name, d.building, c.created_at
       FROM counters c
       INNER JOIN departments d ON c.department_id = d.id
       WHERE c.id = ?`,
      [id]
    );

    if (!counter) {
      return res.status(404).json({ message: 'Counter not found.' });
    }

    return res.status(200).json({ counter });
  } catch (error) {
    return next(error);
  }
};

const createCounter = (req, res, next) => {
  try {
    const { counterCode, departmentId, isActive = 1 } = req.body;
    if (!counterCode || departmentId === undefined) {
      return res.status(400).json({ message: 'counterCode and departmentId are required.' });
    }

    const deptId = parsePositiveId(departmentId);
    if (!deptId) {
      return res.status(400).json({ message: 'departmentId must be a positive integer.' });
    }

    const activeFlag = isActive === false || Number(isActive) === 0 ? 0 : 1;

    const result = run(
      'INSERT INTO counters (counter_code, department_id, is_active) VALUES (?, ?, ?)',
      [String(counterCode).trim(), deptId, activeFlag]
    );

    const counter = get(
      `SELECT c.id, c.counter_code, c.is_active, c.department_id,
              d.name AS department_name, d.building, c.created_at
       FROM counters c
       INNER JOIN departments d ON c.department_id = d.id
       WHERE c.id = ?`,
      [result.lastInsertRowid]
    );

    return res.status(201).json({
      message: 'Counter created successfully.',
      counter,
    });
  } catch (error) {
    return handleSqliteError(error, res, next);
  }
};

const updateCounter = (req, res, next) => {
  try {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      return res.status(400).json({ message: 'Invalid counter ID.' });
    }

    const existing = get('SELECT id, counter_code, department_id, is_active FROM counters WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ message: 'Counter not found.' });
    }

    const { counterCode, departmentId, isActive } = req.body;
    if (counterCode === undefined && departmentId === undefined && isActive === undefined) {
      return res.status(400).json({ message: 'Provide counterCode, departmentId, or isActive to update.' });
    }

    const nextCode = counterCode !== undefined ? String(counterCode).trim() : existing.counter_code;
    const nextDeptId = departmentId !== undefined ? parsePositiveId(departmentId) : existing.department_id;
    if (!nextDeptId) {
      return res.status(400).json({ message: 'departmentId must be a positive integer.' });
    }

    const nextActive =
      isActive !== undefined
        ? isActive === false || Number(isActive) === 0
          ? 0
          : 1
        : existing.is_active;

    run(
      'UPDATE counters SET counter_code = ?, department_id = ?, is_active = ? WHERE id = ?',
      [nextCode, nextDeptId, nextActive, id]
    );

    const counter = get(
      `SELECT c.id, c.counter_code, c.is_active, c.department_id,
              d.name AS department_name, d.building, c.created_at
       FROM counters c
       INNER JOIN departments d ON c.department_id = d.id
       WHERE c.id = ?`,
      [id]
    );

    return res.status(200).json({
      message: 'Counter updated successfully.',
      counter,
    });
  } catch (error) {
    return handleSqliteError(error, res, next);
  }
};

const deleteCounter = (req, res, next) => {
  try {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      return res.status(400).json({ message: 'Invalid counter ID.' });
    }

    const result = run('DELETE FROM counters WHERE id = ?', [id]);
    if (result.changes === 0) {
      return res.status(404).json({ message: 'Counter not found.' });
    }

    return res.status(200).json({ message: 'Counter deleted successfully.' });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  listDepartments,
  createDepartment,
  listCounters,
  getCounterById,
  createCounter,
  updateCounter,
  deleteCounter,
};
