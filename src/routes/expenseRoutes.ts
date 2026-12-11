import express from "express"
import { authMiddleware } from "../middleware/authMiddleware";
import { db } from "../prisma/db";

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

router.get("/groups/:id/expenses",async (req,res)=>{
    try{
        const groupId = Number(req.body.id);

        const userId = Number(req.userId);

        const page = Math.max(1,Number(req.query) || 1);
        const limit = Math.max(20,Number(req.query) || 20);

        const offset = (page-1) *limit;

        if(!Number.isInteger(userId)){
            return res.status(400).json({message:"You are not authenticated"});
        }

        if(!Number.isInteger(groupId)){
            return res.status(400).json({message:"Invalid Group Id"});
        }

        const areYouAMember = await db.orm.public.GroupMember.where({userId:userId, groupId:groupId}).first();
        if(!areYouAMember){
            return res.status(400).json({message:"You are not a member of this group"})
        }

        const group = await db.orm.public.Group.where({id: groupId}).first();

        if(!group){
            return res.status(404).json({message:"Group doesn't exists"});
        }




    }catch(err){
        console.log("Error while fetching expense");
        return res.status(500).json({message:"Internal Server Error"});
    }
})

export default router;
