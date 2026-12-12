import express from "express"
import { authMiddleware } from "../middleware/authMiddleware";
import { db } from "../prisma/db";
import { nameIsCatalogText } from "@prisma/orm-postgres/family-contract";

const router = express.Router();

router.post("/:id/expense", authMiddleware, async (req, res) => {
    try {
        const groupId = Number(req.params.id);
        if (!Number.isInteger(groupId)) {
            return res.status(400).json({ message: "Invalid Group ID" });
        }

        const userId = req.userId;
        const { name, total_amount, who_paid, people_involved } = req.body;

       
        if (!name || total_amount == null || who_paid == null || !Array.isArray(people_involved) || people_involved.length === 0) {
            return res.status(400).json({ message: "All fields are required" });
        }

        
        const totalAmount = Number(total_amount);   
        const paidById = Number(who_paid);
        if (!Number.isInteger(totalAmount) || totalAmount <= 0) {
            return res.status(400).json({ message: "total_amount must be a positive integer (in paise)" });
        }
        if (!Number.isInteger(paidById)) {
            return res.status(400).json({ message: "Invalid who_paid" });
        }

        const member = await db.orm.public.GroupMember.where({ userId, groupId }).first();
        if (!member) {
            return res.status(403).json({ message: "You are not a member of this group" });
        }

        const personPaid = await db.orm.public.GroupMember.where({ userId: paidById, groupId }).first();
        if (!personPaid) {
            return res.status(400).json({ message: "Paying person is not a member of the group" });
        }

        const userIds: number[] = people_involved.map(Number);
        if (userIds.some(id => !Number.isInteger(id))) {
            return res.status(400).json({ message: "people_involved must contain user IDs" });
        }
        const uniqueIds = [...new Set(userIds)];

        const foundMembers = await db.orm.public.GroupMember
            .where((gm) => gm.userId.in(uniqueIds))
            .where({ groupId })
            .select("userId")
            .all();

        const existingMembers = new Set(foundMembers.map(m => m.userId));
        const missingIds = uniqueIds.filter(id => !existingMembers.has(id));
        if (missingIds.length > 0) {
            return res.status(400).json({ message: "These users are not members of the group", missingIds });
        }

        
        const count = uniqueIds.length;
        const base = Math.floor(totalAmount / count);
        const remainder = totalAmount % count;

        const result = await db.transaction(async (tx) => {
            const expense = await tx.orm.public.Expense.create({
                groupId,
                paidById,
                name,
                amountMinor: totalAmount,
            });

            const splits = await tx.orm.public.ExpenseSplit.createAll(
                uniqueIds.map((uid, i) => ({
                    expenseId: expense.id,
                    userId: uid,
                    shareMinor: base + (i < remainder ? 1 : 0),
                }))
            );

            return { expense, splits };
        });

        return res.status(201).json({ message: "Expense created", ...result });
    } catch (err) {
        console.log("Error while creating an expense", err);
        return res.status(500).json({ message: "Internal server error" });
    }
});


router.get("/:groupId/expenses", authMiddleware, async (req, res) => {
    try {
        const groupId = Number(req.params.groupId);
        const userId = Number(req.userId);

        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
        const offset = (page - 1) * limit;

        if (!Number.isInteger(userId)) {
            return res.status(401).json({ message: "You are not authenticated" });
        }

        if (!Number.isInteger(groupId)) {
            return res.status(400).json({ message: "Invalid Group Id" });
        }

        const group = await db.orm.public.Group.where({ id: groupId }).first();
        if (!group) {
            return res.status(404).json({ message: "Group doesn't exist" });
        }

        const areYouAMember = await db.orm.public.GroupMember.where({ userId, groupId }).first();
        if (!areYouAMember) {
            return res.status(403).json({ message: "You are not a member of this group" });
        }

        const expenses = await db.orm.public.Expense
            .where({ groupId })
            .orderBy((e) => e.id.desc())
            .limit(limit)
            .offset(offset)
            .all();

        return res.status(200).json({ message: "Expenses Fetched Successfully", page, limit, expenses });
    } catch (err) {
        console.log("Error while fetching expenses", err);
        return res.status(500).json({ message: "Internal Server Error" });
    }
});

router.get("/:groupId/expenses/:id", authMiddleware, async (req, res) => {
    try {
        const userId = Number(req.userId);
        const expenseId = Number(req.params.id);
        const groupId = Number(req.params.groupId);

        if (!Number.isInteger(userId)) {
            return res.status(401).json({ message: "You are not Authenticated" });
        }
        if (!Number.isInteger(groupId)) {
            return res.status(400).json({ message: "Please Enter a valid Group Id" });
        }
        if (!Number.isInteger(expenseId)) {
            return res.status(400).json({ message: "Please Enter a valid Expense Id" });
        }

        const groupMember = await db.orm.public.GroupMember.where({ userId, groupId }).first();
        if (!groupMember) {
            return res.status(403).json({ message: "You are not a member of this group" });
        }

        const expense = await db.orm.public.Expense.where({ id: expenseId, groupId }).first();
        if (!expense) {
            return res.status(404).json({ message: "No expense found" });
        }

        const expenseSplit = await db.orm.public.ExpenseSplit.where({ expenseId: expense.id }).all();

        return res.status(200).json({ message: "Expense Fetched Successfully", expense, expenseSplit });
    } catch (err) {
        console.log("Error while fetching a single expense", err);
        return res.status(500).json({ message: "Internal Server Error" });
    }
});

router.patch("/:groupId/expenses/:id", authMiddleware, async (req, res) => {
    try {
        const groupId = Number(req.params.groupId);
        const expenseId = Number(req.params.id);

        if (!Number.isInteger(groupId)) {
            return res.status(400).json({ message: "Please Enter a valid Group Id" });
        }
        if (!Number.isInteger(expenseId)) {
            return res.status(400).json({ message: "Please Enter a valid Expense Id" });
        }

        const userId = Number(req.userId);
        if (!Number.isInteger(userId)) {
            return res.status(401).json({ message: "User not Authenticated" });
        }

        const groupMember = await db.orm.public.GroupMember.where({ userId, groupId }).first();
        if (!groupMember) {
            return res.status(403).json({ message: "You are not a member of this group" });
        }

        // Must belong to this group, otherwise a member of group A could edit group B's expense
        const expense = await db.orm.public.Expense.where({ id: expenseId, groupId }).first();
        if (!expense) {
            return res.status(404).json({ message: "No expense Found" });
        }

        const { name, amountMinor, paidById, people_involved } = req.body;

        const updatedData: Record<string, unknown> = {};

        if (name !== undefined) {
            if (typeof name !== "string" || name.trim() === "") {
                return res.status(400).json({ message: "name must be a non-empty string" });
            }
            updatedData.name = name.trim();
        }

        if (amountMinor !== undefined) {
            const amount = Number(amountMinor);
            if (!Number.isInteger(amount) || amount <= 0) {
                return res.status(400).json({ message: "amountMinor must be a positive integer (in paise)" });
            }
            updatedData.amountMinor = amount;
        }

        if (paidById !== undefined) {
            const payerId = Number(paidById);
            if (!Number.isInteger(payerId)) {
                return res.status(400).json({ message: "Invalid paidById" });
            }
            const payer = await db.orm.public.GroupMember.where({ userId: payerId, groupId }).first();
            if (!payer) {
                return res.status(400).json({ message: "Paying person is not a member of the group" });
            }
            updatedData.paidById = payerId;
        }

        const peopleChanged = people_involved !== undefined;
        const amountChanged = amountMinor !== undefined;

        if (Object.keys(updatedData).length === 0 && !peopleChanged) {
            return res.status(400).json({ message: "Please provide at least one detail to update" });
        }

        // Decide who the expense is split between
        let participantIds: number[];
        if (peopleChanged) {
            if (!Array.isArray(people_involved) || people_involved.length === 0) {
                return res.status(400).json({ message: "people_involved must be a non-empty array" });
            }
            const ids: number[] = people_involved.map(Number);
            if (ids.some((id) => !Number.isInteger(id))) {
                return res.status(400).json({ message: "people_involved must contain user IDs" });
            }
            participantIds = [...new Set(ids)];

            const foundMembers = await db.orm.public.GroupMember
                .where((gm) => gm.userId.in(participantIds))
                .where({ groupId })
                .select("userId")
                .all();
            const memberSet = new Set(foundMembers.map((m) => m.userId));
            const missingIds = participantIds.filter((id) => !memberSet.has(id));
            if (missingIds.length > 0) {
                return res.status(400).json({ message: "These users are not members of the group", missingIds });
            }
        } else {
            const existing = await db.orm.public.ExpenseSplit.where({ expenseId }).select("userId").all();
            participantIds = existing.map((s) => s.userId);
        }

        const rebuildSplits = peopleChanged || amountChanged;
        if (rebuildSplits && participantIds.length === 0) {
            return res.status(400).json({ message: "Expense has no participants; provide people_involved" });
        }

        const finalAmount = amountChanged ? (updatedData.amountMinor as number) : expense.amountMinor;
        const count = participantIds.length;
        const base = count ? Math.floor(finalAmount / count) : 0;
        const remainder = count ? finalAmount % count : 0;

        const result = await db.transaction(async (tx) => {
            const updated = Object.keys(updatedData).length
                ? await tx.orm.public.Expense.where({ id: expenseId }).update(updatedData)
                : expense;

            let splits;
            if (rebuildSplits) {
                await tx.orm.public.ExpenseSplit.where({ expenseId }).deleteAll();
                splits = await tx.orm.public.ExpenseSplit.createAll(
                    participantIds.map((uid, i) => ({
                        expenseId,
                        userId: uid,
                        shareMinor: base + (i < remainder ? 1 : 0),
                    }))
                );
            } else {
                splits = await tx.orm.public.ExpenseSplit.where({ expenseId }).all();
            }

            return { expense: updated, splits };
        });

        return res.status(200).json({ message: "Expense updated", ...result });
    } catch (err) {
        console.log("Error while updating the expense", err);
        return res.status(500).json({ message: "Internal Server Error" });
    }
});


router.delete("/:groupId/expenses/:id", authMiddleware, async (req, res) => {
    try {
        const groupId = Number(req.params.groupId);
        const expenseId = Number(req.params.id);
        const userId = Number(req.userId);

        if (!Number.isInteger(groupId)) {
            return res.status(400).json({ message: "Please Enter a valid Group Id" });
        }
        if (!Number.isInteger(expenseId)) {
            return res.status(400).json({ message: "Please Enter a valid Expense Id" });
        }
        if (!Number.isInteger(userId)) {
            return res.status(401).json({ message: "User not Authenticated" });
        }

        const member = await db.orm.public.GroupMember.where({ userId, groupId }).first();
        if (!member) {
            return res.status(403).json({ message: "You are not a member of this group" });
        }

        const expense = await db.orm.public.Expense.where({ id: expenseId, groupId }).first();
        if (!expense) {
            return res.status(404).json({ message: "No Expense Found" });
        }

        
        await db.orm.public.Expense.where({ id: expenseId, groupId }).deleteAll();

        return res.status(200).json({ message: "Expense Deleted Successfully", expense });
    } catch (err) {
        console.log("Error while deleting expense", err);
        return res.status(500).json({ message: "Internal Server Error" });
    }
});

export default router;
